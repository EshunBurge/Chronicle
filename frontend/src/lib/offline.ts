/**
 * The offline write queue.
 *
 * Every create carries a client-made id, so sending it twice is harmless. Every edit
 * carries the version it was based on, so the server refuses to overwrite newer text.
 * A refused edit stays here as a conflict until the person decides what to do.
 */
import { createStore, del, entries, set } from "idb-keyval";

export interface Op {
  qid: string; userId: string; method: "POST" | "PATCH" | "PUT" | "DELETE"; path: string;
  body?: Record<string, any>; label: string; at: number;
  conflict?: Record<string, any>; error?: string;
  /** Set once a send has started: the server may already hold it, so it must not be edited in place. */
  attempted?: boolean;
}
export interface SendResult { status: number; data: any }
export type Sender = (op: Op) => Promise<SendResult>;

const store = createStore("chronicle-queue", "ops");

export async function listOps(userId: string): Promise<Op[]> {
  const all = (await entries<string, Op>(store)).map(([, op]) => op);
  return all.filter((op) => op.userId === userId).sort((a, b) => a.at - b.at);
}
export const saveOp = (op: Op) => set(op.qid, op, store);
export const dropOp = (qid: string) => del(qid, store);

let counter = 0;
/** Add a write, folding edits of something still waiting into that waiting write. */
export async function enqueue(userId: string, method: Op["method"], path: string, body: Op["body"], label: string) {
  if (method === "PATCH" && body) {
    const waiting = await listOps(userId);
    const id = path.split("/").pop();
    const target = waiting.find((op) => !op.conflict && !op.attempted &&
      ((op.method === "POST" && op.body?.id === id && path.startsWith(op.path)) || (op.method === "PATCH" && op.path === path)));
    if (target) {
      const { version, ...changes } = body;
      target.body = { ...target.body, ...changes };
      delete target.error;
      return saveOp(target);
    }
  }
  const at = Date.now() * 1000 + (counter++ % 1000);
  return saveOp({ qid: `${at}-${Math.random().toString(36).slice(2, 8)}`, userId, method, path, body, label, at });
}

let running: Promise<number> | null = null;

/** Send waiting writes in order. Returns how many reached the server. */
export function flush(userId: string, send: Sender): Promise<number> {
  running ??= (async () => {
    let sent = 0;
    const failed = new Set<string>(); // ids whose create did not land
    const ops = await listOps(userId);
    for (const op of ops) {
      if (op.conflict || op.error) {
        if (op.method === "POST" && op.body?.id) failed.add(op.body.id);
        continue;
      }
      // Don't send a reflection for an experience that has not been accepted yet.
      if ([...failed].some((id) => op.path.includes(id) || op.body?.experience_id === id)) continue;
      let result: SendResult;
      op.attempted = true;
      await saveOp(op);
      try {
        result = await send(op);
      } catch {
        break; // still offline
      }
      if (result.status < 300 || (op.method === "DELETE" && result.status === 404)) {
        await dropOp(op.qid);
        sent++;
        // Our own later edits were based on the version we just replaced, so move them forward.
        const version = result.data?.version;
        if (op.method === "PATCH" && version) {
          for (const later of ops) {
            if (later !== op && later.method === "PATCH" && later.path === op.path && later.body?.version === op.body?.version) {
              later.body = { ...later.body, version };
              await saveOp(later);
            }
          }
        }
      } else if (result.status === 401 || result.status === 429 || result.status >= 500) {
        break; // try again later
      } else if (result.status === 409 && result.data?.detail?.code === "conflict") {
        await saveOp({ ...op, conflict: result.data.detail.current });
      } else {
        const detail = result.data?.detail;
        await saveOp({ ...op, error: typeof detail === "string" ? detail : "The server did not accept this." });
        if (op.body?.id) failed.add(op.body.id);
      }
    }
    return sent;
  })().finally(() => (running = null));
  return running;
}
