/** Keeps recently viewed data readable offline, per account, and forgets it on sign-out. */
import { dehydrate, hydrate } from "@tanstack/react-query";
import { clear, createStore, get, set } from "idb-keyval";
import { queryClient, session } from "./api";

const cacheStore = createStore("chronicle-cache", "queries");
const draftStore = createStore("chronicle-drafts", "drafts");
let timer: ReturnType<typeof setTimeout>;
let unsubscribe: (() => void) | null = null;

export async function startCache(userId: string) {
  const saved = await get(userId, cacheStore).catch(() => undefined);
  if (saved) {
    hydrate(queryClient, saved);
    // Restored data is shown at once but never trusted as current.
    await queryClient.invalidateQueries({ refetchType: "none" });
  }
  unsubscribe?.();
  unsubscribe = queryClient.getQueryCache().subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (session.userId !== userId) return;
      const state = dehydrate(queryClient, {
        shouldDehydrateQuery: (q) => q.state.status === "success" && !["me", "search", "public"].includes(String(q.queryKey[0])),
      });
      set(userId, state, cacheStore).catch(() => {});
    }, 800);
  });
}

export async function forgetCache() {
  unsubscribe?.();
  clearTimeout(timer);
  queryClient.clear();
  await Promise.all([clear(cacheStore), clear(draftStore)]).catch(() => {});
}

export const drafts = {
  get: <T>(key: string) => get<T>(`${session.userId}:${key}`, draftStore).catch(() => undefined),
  set: (key: string, value: unknown) => set(`${session.userId}:${key}`, value, draftStore).catch(() => {}),
  drop: (key: string) => set(`${session.userId}:${key}`, undefined, draftStore).catch(() => {}),
};
