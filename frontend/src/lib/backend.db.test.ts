// @vitest-environment jsdom
/** Runs the app's data layer against a real database with the real privacy rules. See supabase/test/run.sh. */
import { PostgrestClient } from "@supabase/postgrest-js";
import { beforeAll, describe, expect, it } from "vitest";
import { handle, exportFile } from "./backend";
import { useClient } from "./supabase";

const url = (import.meta.env.VITE_TEST_API ?? "") as string;
const secret = "test-secret-test-secret-test-secret-000";
const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";

async function token(sub: string) {
  const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const text = (v: string) => new TextEncoder().encode(v);
  const head = `${b64(text('{"alg":"HS256","typ":"JWT"}'))}.${b64(text(JSON.stringify({ sub, role: "authenticated" })))}`;
  const key = await crypto.subtle.importKey("raw", text(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return `${head}.${b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, text(head))))}`;
}
async function as(sub: string | null) {
  const rest = new PostgrestClient(url, { headers: sub ? { Authorization: `Bearer ${await token(sub)}` } : {} });
  useClient({
    from: rest.from.bind(rest), rpc: rest.rpc.bind(rest),
    auth: { getSession: async () => ({ data: { session: sub ? { user: { id: sub, email: `${sub[0]}@example.com`, user_metadata: {} } } : null } }) },
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [] }) }) },
  } as any);
  return rest;
}
const ok = async (method: string, path: string, body?: unknown) => {
  const r = await handle(method, path, body);
  expect(r.status, `${method} ${path} ${JSON.stringify(r.data)}`).toBeLessThan(300);
  return r.data;
};

describe.skipIf(!url)("Chronicle on a real database", () => {
  const exp = crypto.randomUUID(), ref = crypto.randomUUID(), jr = crypto.randomUUID(), col = crypto.randomUUID();
  let mediaId = "";
  beforeAll(() => as(A));

  it("logs, writes, organises and reads back", async () => {
    const made = await ok("POST", "/experiences", { id: exp, media: { type: "book", title: "Emma", creator: "Austen", genres: ["Romance"] }, status: "completed", finished_on: "2026-03-02", rating: 9, favorite: true, tags: ["Reread"] });
    mediaId = made.media.id;
    expect(made.tags).toEqual(["reread"]);
    await ok("POST", "/experiences", { id: exp, media: { type: "book", title: "Emma" } }); // offline retry
    await ok("POST", "/reflections", { id: ref, experience_id: exp, entry_date: "2026-03-03", body_html: '<p>Loved it<img src=x onerror=alert(1)></p>', private_notes: "secret", quotes: ["q"] });
    await ok("POST", "/journal", { id: jr, title: "Day", entry_at: "2026-03-04T12:00:00Z", body_html: "<p>Private day</p>", tags: ["home"], media_ids: [mediaId] });
    await ok("POST", "/collections", { id: col, title: "Best", is_public: true });
    await ok("PUT", `/collections/${col}/items/${mediaId}`);
    const got = await ok("GET", `/experiences/${exp}`);
    expect(got.reflections[0].body_html).toBe("<p>Loved it</p>");
    expect(got.reflections[0].body_text).toBe("Loved it");
    expect((await ok("GET", "/experiences?genre=romance&sort=highest")).total).toBe(1);
    expect((await ok("GET", `/journal?media_id=${mediaId}`)).total).toBe(1);
    expect((await ok("GET", "/search?q=secret")).reflections).toHaveLength(1);
    expect((await ok("GET", "/statistics/yearly?year=2026")).totals).toMatchObject({ entries: 1, reflections: 1, favorites: 1 });
    expect((await ok("GET", "/calendar?start=2026-03-01&end=2026-03-31")).length).toBe(3);
    expect((await ok("GET", "/experiences/facets")).tags).toEqual(["home", "reread"]);
    expect((await ok("GET", "/profile")).total_experiences).toBe(1);
    expect((await ok("GET", `/collections/${col}`)).items).toHaveLength(1);
    expect((await exportFile("csv")).blob.size).toBeGreaterThan(100);
  });

  it("refuses to overwrite newer writing", async () => {
    expect((await ok("PATCH", `/reflections/${ref}`, { version: 1, title: "New" })).version).toBe(2);
    const stale = await handle("PATCH", `/reflections/${ref}`, { version: 1, title: "Old" });
    expect(stale.status).toBe(409);
    expect(stale.data.detail.current.title).toBe("New");
  });

  it("hides everything from another account and blocks tampering", async () => {
    const rest = await as(B);
    for (const t of ["profiles", "media", "experiences", "reflections", "journal", "collections"]) expect((await rest.from(`chron_${t}`).select("*")).data).toEqual([]);
    for (const path of [`/media/${mediaId}`, `/experiences/${exp}`, `/journal/${jr}`, `/collections/${col}`]) expect((await handle("GET", path)).status).toBe(404);
    expect((await handle("DELETE", `/media/${mediaId}`)).status).toBe(404);
    expect((await rest.from("chron_journal").update({ title: "hacked" }).eq("id", jr).select()).data).toEqual([]);
    // Attaching to someone else's records, or writing as them, is refused by the database itself.
    expect((await rest.from("chron_experiences").insert({ media_id: mediaId })).error).toBeTruthy();
    expect((await rest.from("chron_reflections").insert({ experience_id: exp, entry_date: "2026-01-01" })).error).toBeTruthy();
    expect((await rest.from("chron_journal").insert({ user_id: A })).error).toBeTruthy();
    // A borrowed media id in their own journal or collection reveals nothing.
    expect((await ok("POST", "/journal", { entry_at: "2026-01-01T00:00:00Z", media_ids: [mediaId] })).media).toEqual([]);
    await rest.rpc("chron_delete_my_data");
  });

  it("gives signed-out visitors only what was made public", async () => {
    await as(A);
    await ok("PATCH", "/profile", { username: "reader", is_public: true });
    const anon = await as(null);
    for (const t of ["profiles", "media", "journal", "reflections"]) expect((await anon.from(`chron_${t}`).select("*")).error).toBeTruthy();
    expect((await anon.rpc("chron_delete_my_data")).error).toBeTruthy();
    const page = await ok("GET", "/public/reader");
    expect(page.collections[0].items[0].title).toBe("Emma");
    expect(JSON.stringify(page)).not.toMatch(/secret|Private day|Loved it|example\.com/);
  });

  it("deletes one person's data completely", async () => {
    const rest = await as(A);
    await rest.rpc("chron_delete_my_data");
    for (const t of ["profiles", "media", "experiences", "reflections", "journal", "collections"]) expect((await rest.from(`chron_${t}`).select("*")).data).toEqual([]);
  });
});
