/**
 * What the FastAPI server used to do, run in the browser against Supabase.
 * It answers the same paths with the same shapes, so screens and the offline queue did not change.
 * Who may see what is decided by the database (supabase/schema.sql), never by this file.
 */
import DOMPurify from "dompurify";
import { strToU8, zipSync } from "fflate";
import { booksByGenre, details, searchCatalog, trendingBooks } from "./providers";
import { appUrl, supabase } from "./supabase";

type Row = Record<string, any>;
export interface Reply { status: number; data: any }
export class Fail extends Error {
  constructor(public status: number, public detail: unknown) { super(String(detail)); }
}
const notFound = () => new Fail(404, "Not found.");
const BUCKET = "chronicle-images";

/* ---------- database ---------- */

/** Turn a Supabase answer into data, or the status codes the app already understands. */
async function run(query: PromiseLike<{ data: any; error: any; status: number }>): Promise<any> {
  const { data, error, status } = await query;
  if (!error) return data;
  if (!status || /fetch|network|load failed/i.test(error.message)) throw new TypeError(error.message); // offline
  if (status === 401 || error.code === "PGRST301") throw new Fail(401, "Sign in again.");
  if (error.code === "23505") throw new Fail(409, /username/.test(error.message) ? "That username is taken." : "That is already saved.");
  if (error.code === "23503") throw new Fail(404, "Not found.");
  if (error.code === "23514") throw new Fail(422, /dates_in_order/.test(error.message) ? "The finish date is before the start date." : "One of those fields is too long or not allowed.");
  if (status >= 500 || status === 429) throw new Fail(status, "The database had a problem. Try again.");
  throw new Fail(422, "That did not work.");
}

/** Every row the signed-in person has in a table (Supabase hands out 1000 at a time). */
async function all(table: string): Promise<Row[]> {
  const out: Row[] = [];
  for (;;) {
    const rows = await run(supabase.from(`chron_${table}`).select("*").order(table === "profiles" ? "user_id" : "id").range(out.length, out.length + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
const one = async (table: string, id: string): Promise<Row | null> =>
  run(supabase.from(`chron_${table}`).select("*").eq("id", id).maybeSingle());
async function need(table: string, id: string): Promise<Row> {
  const row = await one(table, id);
  if (!row) throw notFound();
  return row;
}
const insert = (table: string, row: Row): Promise<Row> => run(supabase.from(`chron_${table}`).insert(row).select().single());
const change = (table: string, id: string, patch: Row): Promise<Row> =>
  run(supabase.from(`chron_${table}`).update(patch).eq("id", id).select().single());
const remove = async (table: string, id: string) => {
  const rows = await run(supabase.from(`chron_${table}`).delete().eq("id", id).select("id"));
  if (!rows.length) throw notFound();
};

/** The signed-in user. An expired token that cannot be renewed offline is "offline", not "signed out". */
async function currentUser() {
  const { data, error } = await supabase.auth.getSession();
  if (data.session) return data.session.user;
  if (error && (error.name === "AuthRetryableFetchError" || !error.status)) throw new TypeError(error.message);
  throw new Fail(401, "Sign in again.");
}
const userId = async () => (await currentUser()).id;

/* ---------- cleaning input ---------- */

const pick = (body: Row, keys: string[]): Row => Object.fromEntries(keys.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
const cleanTags = (tags: string[]) => [...new Set(tags.map((t) => t.trim().toLowerCase().slice(0, 40)).filter(Boolean))].slice(0, 30);

const TAGS = ["p", "br", "strong", "em", "s", "u", "h2", "h3", "ul", "ol", "li", "blockquote", "code", "pre", "hr", "a"];
export const safeHtml = (html: string) =>
  DOMPurify.sanitize(html || "", { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ["href"], ALLOWED_URI_REGEXP: /^(https?:|mailto:)/i });
function richText(value: string) {
  const body_html = safeHtml(value);
  const spaced = body_html.replace(/<(br|\/p|\/h2|\/h3|\/li|\/blockquote|\/pre)\s*\/?>/g, "\n");
  const plain = new DOMParser().parseFromString(spaced, "text/html").body.textContent ?? "";
  return { body_html, body_text: plain.trim().replace(/\n{3,}/g, "\n\n") };
}

/* ---------- images ---------- */

async function imageUrls(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter(Boolean))] as string[];
  if (!wanted.length) return new Map();
  const me = await userId();
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(wanted.map((id) => `${me}/${id}`), 7 * 24 * 3600);
  return new Map((data ?? []).flatMap((d, i) => (d.signedUrl ? [[wanted[i], d.signedUrl] as [string, string]] : [])));
}

async function upload(form: FormData) {
  const file = form.get("file") as Blob;
  const me = await userId(), id = crypto.randomUUID();
  const { data: held } = await supabase.storage.from(BUCKET).list(me, { limit: 101 });
  if ((held?.length ?? 0) >= 100) throw new Fail(409, "You have reached the limit for uploaded images.");
  const { error } = await supabase.storage.from(BUCKET).upload(`${me}/${id}`, file, { contentType: "image/jpeg" });
  if (error) {
    if (/fetch|network/i.test(error.message)) throw new TypeError(error.message);
    throw new Fail(422, "The image could not be uploaded.");
  }
  return { id, url: (await imageUrls([id])).get(id) ?? "" };
}

/* ---------- shapes ---------- */

type Urls = Map<string, string>;
const mediaShape = (urls: Urls) => (m: Row) => ({
  ...pick(m, ["id", "type", "custom_type", "title", "creator", "year", "genres", "cover_url", "cover_image_id", "provider", "external_id", "details"]),
  cover: (m.cover_image_id && urls.get(m.cover_image_id)) || m.cover_url,
}) as Row;
const reflectionShape = (r: Row) => ({
  ...pick(r, ["id", "experience_id", "title", "body_text", "entry_date", "mood", "prompt", "private_notes", "quotes", "spoiler", "version", "updated_at"]),
  body_html: safeHtml(r.body_html),
}) as Row;

/** The person's whole library, joined up. Personal journals are small enough to do this simply. */
async function library() {
  const [media, experiences, episodes, reflections] = await Promise.all([all("media"), all("experiences"), all("episodes"), all("reflections")]);
  const urls = await imageUrls(media.map((m) => m.cover_image_id));
  const shape = mediaShape(urls);
  const works = new Map(media.map((m) => [m.id, shape(m)]));
  const bySeason = (a: Row, b: Row) => a.season - b.season || a.episode - b.episode;
  const byEntry = (a: Row, b: Row) => (a.entry_date + a.created_at).localeCompare(b.entry_date + b.created_at);
  const exps: Row[] = experiences.map((e) => ({
    ...pick(e, ["id", "media_id", "status", "status_note", "started_on", "finished_on", "rating", "favorite", "is_repeat", "review", "review_public", "progress", "progress_total", "version", "created_at", "updated_at"]),
    media: works.get(e.media_id), tags: [...e.tags].sort(),
    episodes: episodes.filter((x) => x.experience_id === e.id).sort(bySeason).map((x) => pick(x, ["id", "season", "episode", "title", "watched_on"])),
    reflections: reflections.filter((r) => r.experience_id === e.id).sort(byEntry).map(reflectionShape),
  }));
  const mediaOf = new Map(exps.map((e) => [e.id, e.media]));
  const refs: Row[] = [...reflections].sort(byEntry).reverse().map((r) => ({ ...reflectionShape(r), media: mediaOf.get(r.experience_id) }));
  return { works, experiences: exps, reflections: refs };
}
type Library = Awaited<ReturnType<typeof library>>;

const journalShape = (works: Map<string, Row>) => (j: Row) => ({
  ...pick(j, ["id", "title", "body_text", "entry_at", "mood", "version", "updated_at"]),
  body_html: safeHtml(j.body_html), tags: [...j.tags].sort(),
  media: j.media_ids.map((id: string) => works.get(id)).filter(Boolean),
}) as Row;
const collectionShape = (works: Map<string, Row>, urls: Urls) => (c: Row) => ({
  ...pick(c, ["id", "title", "description", "is_public", "cover_image_id", "updated_at"]),
  cover: (c.cover_image_id && urls.get(c.cover_image_id)) || "",
  items: c.media_ids.map((id: string) => works.get(id)).filter(Boolean),
}) as Row;

async function journals(works: Map<string, Row>) {
  return (await all("journal")).sort((a, b) => Date.parse(b.entry_at) - Date.parse(a.entry_at)).map(journalShape(works));
}
async function collections(works: Map<string, Row>) {
  const rows = (await all("collections")).sort((a, b) => a.title.localeCompare(b.title));
  return rows.map(collectionShape(works, await imageUrls(rows.map((c) => c.cover_image_id))));
}

function paged(rows: Row[], page = 1, size = 30) {
  return { items: rows.slice((page - 1) * size, page * size), total: rows.length, page, page_size: size, has_more: page * size < rows.length };
}
const has = (q: string, ...values: unknown[]) => values.some((v) => String(v ?? "").toLowerCase().includes(q.toLowerCase()));
const dayOf = (e: Row): string => e.finished_on || e.started_on || e.created_at.slice(0, 10);

/* ---------- media and experiences ---------- */

const MEDIA_FIELDS = ["type", "custom_type", "title", "creator", "year", "genres", "cover_url", "cover_image_id", "provider", "external_id", "details"];
const EXP_FIELDS = ["status", "status_note", "started_on", "finished_on", "rating", "favorite", "is_repeat", "review", "review_public", "progress", "progress_total", "tags"];

async function createMedia(body: Row): Promise<Row> {
  if (body.id) { const found = await one("media", body.id); if (found) return found; }
  const row = pick(body, ["id", ...MEDIA_FIELDS]);
  if (row.genres) row.genres = cleanTags(row.genres);
  if (row.provider && row.external_id) {
    const found = await run(supabase.from("chron_media").select("*").eq("provider", row.provider).eq("external_id", row.external_id).maybeSingle());
    if (found) return found;
    row.details = { ...(await details(row.provider, row.external_id)), ...row.details };
  } else row.provider = row.external_id = null;
  return insert("media", row);
}

const shapedExperience = async (id: string) => {
  const found = (await library()).experiences.find((e) => e.id === id);
  if (!found) throw notFound();
  return found;
};

async function createExperience(body: Row) {
  if (body.id && (await one("experiences", body.id))) return shapedExperience(body.id);
  const media = body.media ? await createMedia(body.media) : await need("media", body.media_id);
  const row = pick(body, ["id", ...EXP_FIELDS]);
  if (row.tags) row.tags = cleanTags(row.tags);
  if (row.is_repeat == null) {
    const before = await run(supabase.from("chron_experiences").select("id").eq("media_id", media.id).eq("status", "completed").limit(1));
    row.is_repeat = row.status !== "want" && before.length > 0;
  }
  const saved = await insert("experiences", { ...row, media_id: media.id });
  return shapedExperience(saved.id);
}

/** Save only if nothing newer is there; otherwise hand back the newer copy so the person can choose. */
async function versioned(table: string, id: string, version: number, patch: Row, current: (row: Row) => unknown) {
  const rows = await run(supabase.from(`chron_${table}`).update(patch).eq("id", id).eq("version", version).select());
  if (rows.length) return rows[0];
  const row = await need(table, id);
  throw new Fail(409, { code: "conflict", message: "This was changed somewhere else.", current: await current(row) });
}

async function listExperiences(p: URLSearchParams) {
  const lib = await library();
  const get = (k: string) => p.get(k) || "";
  let rows = lib.experiences;
  const keep = (test: (e: Row) => boolean) => { rows = rows.filter(test); };
  if (get("type")) keep((e) => e.media.type === get("type"));
  if (get("status")) keep((e) => e.status === get("status"));
  if (get("favorite")) keep((e) => e.favorite === (get("favorite") === "true"));
  if (get("min_rating")) keep((e) => e.rating >= Number(get("min_rating")));
  if (get("genre")) keep((e) => e.media.genres.includes(get("genre").toLowerCase()));
  if (get("tag")) keep((e) => e.tags.includes(get("tag").toLowerCase()));
  if (get("collection_id")) { const c = await need("collections", get("collection_id")); keep((e) => c.media_ids.includes(e.media_id)); }
  if (get("date_from")) keep((e) => dayOf(e) >= get("date_from"));
  if (get("date_to")) keep((e) => dayOf(e) <= get("date_to"));
  if (get("q")) keep((e) => has(get("q"), e.media.title, e.media.creator));
  if (get("repeated") === "true") {
    const count = new Map<string, number>();
    lib.experiences.filter((e) => e.status === "completed").forEach((e) => count.set(e.media_id, (count.get(e.media_id) ?? 0) + 1));
    keep((e) => (count.get(e.media_id) ?? 0) > 1);
  }
  const added = (a: Row, b: Row) => b.created_at.localeCompare(a.created_at);
  const orders: Record<string, (a: Row, b: Row) => number> = {
    added,
    completed: (a, b) => (b.finished_on ?? "").localeCompare(a.finished_on ?? "") || added(a, b),
    oldest: (a, b) => dayOf(a).localeCompare(dayOf(b)),
    highest: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || added(a, b),
    lowest: (a, b) => (a.rating ?? 11) - (b.rating ?? 11) || added(a, b),
    title: (a, b) => a.media.title.localeCompare(b.media.title),
  };
  rows = [...rows].sort(orders[get("sort")] ?? added);
  return paged(rows, Number(get("page")) || 1, Math.min(Number(get("page_size")) || 30, 100));
}

/* ---------- profile ---------- */

const PROFILE_FIELDS = ["display_name", "username", "bio", "avatar_image_id", "favorite_categories", "favorite_genres", "is_public", "onboarded", "rating_scale", "status_labels"];

async function profileRow(): Promise<Row> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) throw new Fail(401, "Sign in again.");
  const find = () => run(supabase.from("chron_profiles").select("*").eq("user_id", user.id).maybeSingle());
  const found = await find();
  if (found) return found;
  // First visit: make the profile. Ignoring duplicates covers two tabs doing this at once.
  await run(supabase.from("chron_profiles").upsert(
    { user_id: user.id, display_name: String(user.user_metadata?.display_name ?? "").slice(0, 80) }, { onConflict: "user_id", ignoreDuplicates: true }));
  return find();
}

async function profile() {
  const p = await profileRow();
  const lib = await library();
  const { data } = await supabase.auth.getSession();
  const favorites: Record<string, Map<string, Row>> = {};
  for (const e of lib.experiences.filter((e) => e.favorite)) (favorites[e.media.type] ??= new Map()).set(e.media_id, e.media);
  return {
    ...pick(p, PROFILE_FIELDS), email: data.session!.user.email, username: p.username ?? "",
    avatar: (await imageUrls([p.avatar_image_id])).get(p.avatar_image_id) ?? "",
    notifications: { reading_reminder: false, weekly_reflection: false, monthly_recap: false, want_list: false },
    push_public_key: "", joined: p.created_at.slice(0, 10),
    total_experiences: lib.experiences.filter((e) => e.status !== "want").length,
    favorites: Object.fromEntries(Object.entries(favorites).map(([k, v]) => [k, [...v.values()].slice(0, 12)])),
  };
}

/* ---------- statistics, calendar, search ---------- */

const PLURAL: Record<string, string> = { book: "books", movie: "films" };
const counted = (values: string[]) => {
  const map = new Map<string, number>();
  values.forEach((v) => map.set(v, (map.get(v) ?? 0) + 1));
  return [...map].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
};
const mean = (v: number[]) => Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100;
const byKey = <T,>(rows: Row[], key: (r: Row) => string, value: (r: Row) => T) => {
  const map = new Map<string, T[]>();
  rows.forEach((r) => map.set(key(r), [...(map.get(key(r)) ?? []), value(r)]));
  return [...map].sort((a, b) => a[0].localeCompare(b[0]));
};

export function summary(lib: Pick<Library, "experiences" | "reflections">, year: number | null) {
  const inYear = (d: string) => year === null || d.startsWith(String(year));
  const everything = lib.experiences.filter((e) => e.status !== "want");
  const logged = everything.filter((e) => inYear(dayOf(e)));
  const done = logged.filter((e) => e.status === "completed");
  const reflections = lib.reflections.filter((r) => inYear(r.entry_date)).length;
  const genres = counted(logged.flatMap((e) => e.media.genres));
  const months = counted(logged.map((e) => dayOf(e).slice(0, 7)));
  const rated = byKey(logged.filter((e) => e.rating).flatMap((e) => e.media.genres.map((g: string) => ({ g, rating: e.rating }))), (r) => r.g, (r) => r.rating as number);

  const when = year ? `in ${year}` : "so far";
  const insights: string[] = [];
  const [top, next] = genres;
  if (top && top.count >= 3 && (!next || top.count > next.count)) insights.push(`${top.name[0].toUpperCase()}${top.name.slice(1)} was your most logged genre ${when}, with ${top.count} entries.`);
  if (months.length >= 2 && months[0].count > months[1].count) {
    const [y, m] = months[0].name.split("-").map(Number);
    const label = new Date(y, m - 1).toLocaleString("en-US", { month: "long" }) + (year ? "" : ` ${y}`);
    insights.push(`${label} was your most active month, with ${months[0].count} entries.`);
  }
  if (reflections) insights.push(`You wrote ${reflections} reflection${reflections === 1 ? "" : "s"} ${when}.`);
  for (const type of ["movie", "book"]) {
    const liked = counted(done.filter((e) => e.media.type === type && e.media.year && e.rating >= 8).map((e) => String(Math.floor(e.media.year / 10) * 10)));
    const total = liked.reduce((n, d) => n + d.count, 0);
    if (total >= 4 && liked[0].count * 2 > total) insights.push(`Most of your highest-rated ${PLURAL[type]} came from the ${liked[0].name}s.`);
  }
  const again = done.filter((e) => e.is_repeat).length;
  if (again) insights.push(`You returned to something you already knew ${again} time${again === 1 ? "" : "s"}.`);

  return {
    year,
    totals: {
      entries: logged.length, completed: Object.fromEntries(counted(done.map((e) => e.media.type)).map((c) => [c.name, c.count])),
      reflections, favorites: logged.filter((e) => e.favorite).length,
      abandoned: logged.filter((e) => e.status === "abandoned").length,
      pages_read: done.filter((e) => e.media.type === "book").reduce((n, e) => n + (Number(e.media.details.pages || e.progress_total) || 0), 0),
    },
    monthly: byKey(logged, (e) => dayOf(e).slice(0, 7), () => 1).map(([month, v]) => ({ month, count: v.length })),
    yearly: byKey(everything, (e) => dayOf(e).slice(0, 4), () => 1).map(([name, v]) => ({ name, count: v.length })),
    categories: counted(logged.map((e) => e.media.type)).slice(0, 10),
    genres: genres.slice(0, 10),
    top_rated_genres: rated.filter(([, v]) => v.length >= 2).map(([name, v]) => ({ name, average: mean(v), count: v.length }))
      .sort((a, b) => b.average - a.average || b.count - a.count).slice(0, 8),
    average_ratings: byKey(done.filter((e) => e.rating), (e) => dayOf(e).slice(0, 7), (e) => e.rating as number).map(([month, v]) => ({ month, average: mean(v) })),
    movies_by_release_year: byKey(done.filter((e) => e.media.type === "movie" && e.media.year), (e) => String(e.media.year), () => 1).map(([name, v]) => ({ name, count: v.length })),
    years: [...new Set(everything.map((e) => Number(dayOf(e).slice(0, 4))))].sort((a, b) => b - a),
    highlights: done.filter((e) => e.favorite || e.rating >= 9).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || dayOf(a).localeCompare(dayOf(b))).slice(0, 8),
    insights,
  };
}

async function calendar(start: string, end: string) {
  const lib = await library();
  const out: Row[] = [];
  const add = (date: string | null, kind: string, media: Row, link: string, detail = "") => {
    if (date && date >= start && date <= end) out.push({ date, kind, link, detail, media });
  };
  for (const e of lib.experiences) {
    const link = `/media/${e.media_id}`;
    if (e.status !== "want") add(e.started_on, "started", e.media, link);
    if (e.status === "completed") add(e.finished_on, "finished", e.media, link);
    e.episodes.forEach((x: Row) => add(x.watched_on, "episode", e.media, link, `Season ${x.season}, episode ${x.episode}`));
    e.reflections.forEach((r: Row) => add(r.entry_date, "reflection", e.media, link, r.title || r.body_text.slice(0, 120)));
  }
  const day = 86_400_000;
  for (const j of await journals(lib.works)) {
    const at = Date.parse(j.entry_at);
    // A day's margin each side: the screen places entries by this device's time zone.
    if (at >= Date.parse(start) - day && at < Date.parse(end) + 2 * day)
      out.push({ date: j.entry_at.slice(0, 10), at: j.entry_at, kind: "journal", link: `/journal/${j.id}`, detail: j.title || j.body_text.slice(0, 120), media: null });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

async function searchEverything(q: string) {
  const lib = await library();
  const [journal, groups] = [await journals(lib.works), await collections(lib.works)];
  return {
    media: [...lib.works.values()].filter((m) => has(q, m.title, m.creator, m.genres)).slice(0, 20),
    reflections: lib.reflections.filter((r) => has(q, r.title, r.body_text, r.private_notes, r.quotes)).slice(0, 20),
    experiences: lib.experiences.filter((e) => has(q, e.review, e.status_note)).slice(0, 20),
    journal: journal.filter((j) => has(q, j.title, j.body_text)).slice(0, 20),
    collections: groups.filter((c) => has(q, c.title, c.description)).slice(0, 20),
    tags: [...new Set([...lib.experiences, ...journal].flatMap((r) => r.tags as string[]))].filter((t) => has(q, t)).slice(0, 20),
  };
}

/* ---------- discover ---------- */

async function recommended(type: string | null, genre: string | null, year: string | null) {
  if (type && type !== "book") return [];
  if (genre) return [await booksByGenre(`Matching ${genre.toLowerCase()}`, genre.toLowerCase(), year ?? undefined)];
  const lib = await library();
  const score = new Map<string, number>();
  for (const e of lib.experiences.filter((e) => e.media.type === "book" && !["want", "abandoned"].includes(e.status))) {
    const weight = 1 + (e.favorite ? 2 : 0) + (e.rating >= 8 ? 2 : 0) - (e.rating && e.rating <= 4 ? 2 : 0);
    e.media.genres.forEach((g: string) => score.set(g, (score.get(g) ?? 0) + weight));
  }
  const p = await profileRow();
  const picks = new Map<string, string>(
    [...score].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([g]) => [g, `Because of the ${g} you have enjoyed`]));
  p.favorite_genres.forEach((g: string) => picks.has(g) || picks.set(g, `Because you chose ${g} as an interest`));
  const have = new Set([...lib.works.values()].map((m) => `${m.type}:${m.title.toLowerCase()}`));
  const built = await Promise.all([...picks].slice(0, 4).map(([g, reason]) => booksByGenre(reason, g, year ?? undefined)));
  return built.map((s) => ({ ...s, items: s.items.filter((i) => !have.has(`${i.type}:${i.title.toLowerCase()}`)) })).filter((s) => s.items.length || s.message);
}

/* ---------- export ---------- */

async function exportData() {
  const lib = await library();
  const { favorites, push_public_key, notifications, ...me } = await profile() as Row;
  return {
    app: "chronicle", version: 1, exported: new Date().toISOString().slice(0, 10), profile: me,
    media: [...lib.works.values()], experiences: lib.experiences,
    journal: await journals(lib.works), collections: await collections(lib.works),
  };
}

/** Stops spreadsheet programs running exported text as a formula. */
export function csv(rows: Row[]): string {
  if (!rows.length) return "";
  const cell = (v: unknown) => {
    let text = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const keys = Object.keys(rows[0]);
  return [keys, ...rows.map((r) => keys.map((k) => r[k]))].map((line) => line.map(cell).join(",")).join("\r\n") + "\r\n";
}

export async function exportFile(format: "json" | "csv"): Promise<{ name: string; blob: Blob }> {
  const data = await exportData();
  if (format === "json") return { name: `chronicle-${data.exported}.json`, blob: new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }) };
  const tables: Record<string, Row[]> = {
    experiences: data.experiences.map((e) => ({ title: e.media.title, type: e.media.type, creator: e.media.creator, ...pick(e, ["status", "started_on", "finished_on", "rating", "favorite", "is_repeat", "review", "status_note"]), tags: e.tags.join("; ") })),
    reflections: data.experiences.flatMap((e) => e.reflections.map((r: Row) => ({ title: e.media.title, ...pick(r, ["entry_date", "mood", "prompt", "body_text", "private_notes"]), quotes: r.quotes.join(" | ") }))),
    journal: data.journal.map((j) => pick(j, ["entry_at", "title", "mood", "body_text"])),
    collections: data.collections.flatMap((c) => c.items.map((m: Row, n: number) => ({ collection: c.title, position: n + 1, title: m.title }))),
  };
  const zip = zipSync(Object.fromEntries(Object.entries(tables).map(([n, rows]) => [`${n}.csv`, strToU8(csv(rows))])));
  return { name: `chronicle-${data.exported}-csv.zip`, blob: new Blob([zip as BlobPart], { type: "application/zip" }) };
}

/* ---------- accounts ---------- */

const account = (user: { id: string; email?: string }) => ({ id: user.id, email: user.email ?? "" });
function authFail(error: { message: string; status?: number }): never {
  if (!error.status) throw new TypeError(error.message);
  throw new Fail(error.status, error.message);
}
async function confirmPassword(password: string, message: string) {
  const { data } = await supabase.auth.getSession();
  const { error } = await supabase.auth.signInWithPassword({ email: data.session?.user.email ?? "", password });
  if (error) { if (!error.status) throw new TypeError(error.message); throw new Fail(403, message); }
}

async function auth(action: string, body: Row) {
  if (action === "me") return account(await currentUser());
  if (action === "login") {
    const { data, error } = await supabase.auth.signInWithPassword({ email: body.email, password: body.password });
    if (error) authFail(error);
    return account(data.user!);
  }
  if (action === "register") {
    const { data, error } = await supabase.auth.signUp({ email: body.email, password: body.password, options: { data: { display_name: body.display_name }, emailRedirectTo: appUrl() } });
    if (error) authFail(error);
    if (!data.session) return { confirm: true, message: "Check your email and open the link to finish creating your account." };
    return account(data.user!);
  }
  if (action === "logout") { await supabase.auth.signOut({ scope: "local" }); return null; }
  if (action === "password-reset") {
    const { error } = await supabase.auth.resetPasswordForEmail(body.email, { redirectTo: `${appUrl()}reset-password` });
    if (error) authFail(error);
    return { message: "If that account exists, a reset link is on its way." };
  }
  if (action === "password-reset/confirm") {
    const { error } = await supabase.auth.updateUser({ password: body.password });
    if (error) throw new Fail(400, "That reset link has expired. Request a new one.");
    await supabase.auth.signOut();
    return null;
  }
  if (action === "password-change") {
    await confirmPassword(body.current_password, "Your current password is not right.");
    const { error } = await supabase.auth.updateUser({ password: body.new_password });
    if (error) authFail(error);
    await supabase.auth.signOut({ scope: "others" });
    return null;
  }
  throw notFound();
}

/* ---------- routes ---------- */

async function route(method: string, path: string, body: any): Promise<unknown> {
  const url = new URL(path, "https://x");
  const p = url.searchParams;
  const [root, a, b, c] = url.pathname.slice(1).split("/");
  const key = `${method} ${root}`;

  if (root === "auth") return auth(url.pathname.slice("/auth/".length), body ?? {});
  if (root === "config") return { email_enabled: true, signup_code_required: false, contact_email: import.meta.env.VITE_CONTACT_EMAIL ?? "" };
  if (root === "public") {
    const found = await run(supabase.rpc("chron_public_profile", { name: decodeURIComponent(a) }));
    if (!found) throw new Fail(404, "There is no public profile here.");
    return found;
  }
  await userId();

  if (root === "media") {
    if (method === "GET" && a === "search") {
      const type = p.get("type") as any, q = p.get("q") ?? "";
      const mine = (await all("media")).filter((m) => m.type === type && has(q, m.title)).sort((x, y) => x.title.localeCompare(y.title)).slice(0, 8);
      return { library: mine.map(mediaShape(await imageUrls(mine.map((m) => m.cover_image_id)))), ...(await searchCatalog(type, q)) };
    }
    if (method === "GET" && a === "custom-types") return [...new Set((await all("media")).map((m) => m.custom_type).filter(Boolean))];
    const shaped = async (row: Row) => mediaShape(await imageUrls([row.cover_image_id]))(row);
    if (method === "POST" && !a) return shaped(await createMedia(body));
    if (method === "GET") {
      const lib = await library(), work = lib.works.get(a);
      if (!work) throw notFound();
      return { ...work, experiences: lib.experiences.filter((e) => e.media_id === a).sort((x, y) => y.created_at.localeCompare(x.created_at)) };
    }
    if (method === "PATCH") {
      const patch = pick(body, ["custom_type", "title", "creator", "year", "genres", "cover_url", "cover_image_id", "details"]);
      if (patch.genres) patch.genres = cleanTags(patch.genres);
      return shaped(await change("media", a, { ...patch, updated_at: new Date().toISOString() }));
    }
    if (method === "DELETE") return remove("media", a);
  }

  if (root === "experiences") {
    if (b === "episodes") {
      if (method === "POST") {
        await need("experiences", a);
        await run(supabase.from("chron_episodes").upsert({ user_id: await userId(), experience_id: a, ...pick(body, ["season", "episode", "title", "watched_on"]) }, { onConflict: "experience_id,season,episode" }));
        return shapedExperience(a);
      }
      if (method === "DELETE") return remove("episodes", c);
    }
    if (method === "GET" && !a) return listExperiences(p);
    if (method === "GET" && a === "facets") {
      const [media, exps, journal] = await Promise.all([all("media"), all("experiences"), all("journal")]);
      return { genres: [...new Set(media.flatMap((m) => m.genres))].sort(), tags: [...new Set([...exps, ...journal].flatMap((r) => r.tags))].sort() };
    }
    if (method === "GET") return shapedExperience(a);
    if (method === "POST") return createExperience(body);
    if (method === "PATCH") {
      const patch = pick(body, EXP_FIELDS);
      if (patch.tags) patch.tags = cleanTags(patch.tags);
      await versioned("experiences", a, body.version, patch, () => shapedExperience(a));
      return shapedExperience(a);
    }
    if (method === "DELETE") return remove("experiences", a);
  }

  if (root === "reflections") {
    if (key === "GET reflections" && !a) return paged((await library()).reflections, Number(p.get("page")) || 1);
    if (method === "GET") {
      const found = (await library()).reflections.find((r) => r.id === a);
      if (!found) throw notFound();
      return found;
    }
    const fields = ["title", "body_html", "entry_date", "mood", "prompt", "private_notes", "quotes", "spoiler"];
    const patch = pick(body ?? {}, fields);
    if (patch.body_html !== undefined) Object.assign(patch, richText(patch.body_html));
    if (method === "POST") {
      if (body.id) { const found = await one("reflections", body.id); if (found) return reflectionShape(found); }
      return reflectionShape(await insert("reflections", { ...pick(body, ["id", "experience_id"]), ...patch }));
    }
    if (method === "PATCH") return reflectionShape(await versioned("reflections", a, body.version, patch, reflectionShape));
    if (method === "DELETE") return remove("reflections", a);
  }

  if (root === "journal") {
    const shape = async (row: Row) => journalShape((await library()).works)(row);
    if (method === "GET" && !a) {
      const q = p.get("q"), tag = p.get("tag")?.toLowerCase(), mood = p.get("mood"), media = p.get("media_id");
      const rows = (await journals((await library()).works)).filter((j) =>
        (!q || has(q, j.title, j.body_text)) && (!tag || j.tags.includes(tag)) && (!mood || j.mood === mood) && (!media || j.media.some((m: Row) => m.id === media)));
      return paged(rows, Number(p.get("page")) || 1);
    }
    if (method === "GET") return shape(await need("journal", a));
    if (method === "DELETE") return remove("journal", a);
    const patch = pick(body, ["title", "body_html", "entry_at", "mood", "tags", "media_ids"]);
    if (patch.body_html !== undefined) Object.assign(patch, richText(patch.body_html));
    if (patch.tags) patch.tags = cleanTags(patch.tags);
    if (method === "POST") {
      if (body.id) { const found = await one("journal", body.id); if (found) return shape(found); }
      return shape(await insert("journal", { ...pick(body, ["id"]), ...patch }));
    }
    if (method === "PATCH") return shape(await versioned("journal", a, body.version, patch, shape));
  }

  if (root === "collections") {
    const shaped = async (id: string) => {
      const found = (await collections((await library()).works)).find((x) => x.id === id);
      if (!found) throw notFound();
      return found;
    };
    const save = async (patch: Row) => { await change("collections", a, { ...patch, updated_at: new Date().toISOString() }); return shaped(a); };
    if (b === "items") {
      const record = await need("collections", a);
      if (method === "PUT") { await need("media", c); return save({ media_ids: [...new Set([...record.media_ids, c])] }); }
      if (method === "DELETE") return save({ media_ids: record.media_ids.filter((id: string) => id !== c) });
    }
    if (method === "GET") return a ? shaped(a) : collections((await library()).works);
    if (method === "DELETE") return remove("collections", a);
    const patch = pick(body, ["title", "description", "cover_image_id", "is_public", "media_ids"]);
    if (method === "POST") {
      if (body.id && (await one("collections", body.id))) return shaped(body.id);
      return shaped((await insert("collections", { ...pick(body, ["id"]), ...patch })).id);
    }
    if (method === "PATCH") return save(patch);
  }

  if (root === "profile") {
    if (method === "PATCH") {
      const patch = pick(body, PROFILE_FIELDS);
      if ("username" in patch) patch.username = patch.username || null;
      if (patch.favorite_genres) patch.favorite_genres = cleanTags(patch.favorite_genres);
      await profileRow();
      if (Object.keys(patch).length) await run(supabase.from("chron_profiles").update(patch).eq("user_id", await userId()).select().single());
    }
    return profile();
  }

  if (key === "POST images") return upload(body);
  if (root === "statistics") {
    const data = summary(await library(), a === "yearly" ? Number(p.get("year")) : null);
    return a === "categories" ? pick(data, ["categories", "genres", "top_rated_genres"]) : data;
  }
  if (root === "calendar") return calendar(p.get("start")!, p.get("end")!);
  if (root === "search") return searchEverything(p.get("q") ?? "");
  if (root === "discover") {
    if (a === "trending") return !p.get("type") || p.get("type") === "book" ? [await trendingBooks()] : [];
    return recommended(p.get("type"), p.get("genre"), p.get("year"));
  }
  if (key === "POST account") {
    await confirmPassword(body.password, "That password is not right.");
    const me = await userId();
    const { data: files } = await supabase.storage.from(BUCKET).list(me, { limit: 1000 });
    if (files?.length) await supabase.storage.from(BUCKET).remove(files.map((f) => `${me}/${f.name}`));
    await run(supabase.rpc("chron_delete_my_data"));
    await supabase.auth.signOut();
    return null;
  }
  throw notFound();
}

/** Same contract as the old fetch call: a status and a body, throwing only when offline. */
export async function handle(method: string, path: string, body?: unknown): Promise<Reply> {
  try {
    const data = await route(method, path, body);
    return { status: data == null ? 204 : method === "POST" ? 201 : 200, data: data ?? null };
  } catch (error) {
    if (error instanceof Fail) return { status: error.status, data: { detail: error.detail } };
    throw error;
  }
}
