import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { dropOp, enqueue, flush, listOps, type Op } from "./offline";

const ok = async () => ({ status: 201, data: {} });
const offline = async (): Promise<never> => { throw new TypeError("offline"); };

beforeEach(async () => { for (const op of await listOps("u")) await dropOp(op.qid); });

describe("offline queue", () => {
  it("keeps writes while offline and sends them in order later", async () => {
    await enqueue("u", "POST", "/experiences", { id: "e1" }, "log");
    await enqueue("u", "POST", "/reflections", { id: "r1", experience_id: "e1" }, "reflect");
    expect(await flush("u", offline)).toBe(0);
    const seen: string[] = [];
    expect(await flush("u", async (op) => { seen.push(op.path); return ok(); })).toBe(2);
    expect(seen).toEqual(["/experiences", "/reflections"]);
    expect(await listOps("u")).toEqual([]);
  });

  it("folds edits into a write that has not been sent", async () => {
    await enqueue("u", "PATCH", "/journal/j1", { version: 1, title: "a" }, "edit");
    await enqueue("u", "PATCH", "/journal/j1", { version: 1, mood: "Calm" }, "edit");
    const ops = await listOps("u");
    expect(ops).toHaveLength(1);
    expect(ops[0].body).toEqual({ version: 1, title: "a", mood: "Calm" });
  });

  it("does not edit a write the server may already have, and moves the later edit forward", async () => {
    await enqueue("u", "PATCH", "/journal/j1", { version: 1, title: "first" }, "edit");
    await flush("u", offline); // sent, but no answer came back
    await enqueue("u", "PATCH", "/journal/j1", { version: 1, title: "second" }, "edit");
    expect(await listOps("u")).toHaveLength(2);
    const versions: number[] = [];
    await flush("u", async (op: Op) => { versions.push(op.body!.version); return { status: 200, data: { version: op.body!.version + 1 } }; });
    expect(versions).toEqual([1, 2]);
  });

  it("holds a conflicting edit for the person to resolve", async () => {
    await enqueue("u", "PATCH", "/reflections/r1", { version: 1, body_html: "mine" }, "edit");
    await flush("u", async () => ({ status: 409, data: { detail: { code: "conflict", current: { body_html: "theirs", version: 2 } } } }));
    const [op] = await listOps("u");
    expect(op.body!.body_html).toBe("mine");
    expect(op.conflict!.body_html).toBe("theirs");
  });

  it("does not send children of a create that was rejected", async () => {
    await enqueue("u", "POST", "/experiences", { id: "e9" }, "log");
    await enqueue("u", "POST", "/reflections", { id: "r9", experience_id: "e9" }, "reflect");
    const seen: string[] = [];
    await flush("u", async (op) => { seen.push(op.path); return { status: 422, data: { detail: "bad" } }; });
    expect(seen).toEqual(["/experiences"]);
    expect(await listOps("u")).toHaveLength(2);
  });

  it("never sends one account's writes for another", async () => {
    await enqueue("u", "POST", "/journal", { id: "x" }, "entry");
    expect(await flush("someone-else", ok)).toBe(0);
  });
});
