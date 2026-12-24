import { QueryClient } from "@tanstack/react-query";
import { enqueue, flush, listOps, type Op } from "./offline";
import { useUI } from "./store";

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) { super(message); }
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, gcTime: 7 * 24 * 3600_000, networkMode: "offlineFirst",
      retry: (count, error) => !(error instanceof ApiError) && count < 1,
    },
    mutations: { networkMode: "always" },
  },
});

export const session = { userId: "" };

async function send(method: string, path: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const response = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: { "X-Chronicle": "1", ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
    body: isForm ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  return { status: response.status, data };
}

function message(data: any, status: number): string {
  const detail = data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]) {
    const field = detail[0].loc?.filter((p: unknown) => typeof p === "string" && p !== "body").join(" ");
    return `${field ? `${field}: ` : ""}${String(detail[0].msg).replace("Value error, ", "")}`;
  }
  return detail?.message ?? (status >= 500 ? "The server had a problem. Try again." : "That did not work.");
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let result;
  try {
    result = await send(method, path, body);
  } catch {
    throw new ApiError(0, "You are offline.");
  }
  if (result.status >= 400) {
    if (result.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event("chronicle:signed-out"));
    throw new ApiError(result.status, message(result.data, result.status), result.data);
  }
  return result.data as T;
}
export const get = <T>(path: string) => api<T>("GET", path);

export async function refreshQueueState() {
  if (!session.userId) return;
  const ops = await listOps(session.userId);
  const problems = ops.filter((o) => o.conflict || o.error).length;
  useUI.setState({ pending: ops.length - problems, problems });
}

export async function syncNow() {
  if (!session.userId) return;
  const sent = await flush(session.userId, (op: Op) => send(op.method, op.path, op.body));
  await refreshQueueState();
  if (sent) {
    await queryClient.invalidateQueries();
    useUI.getState().say(`Synced ${sent} ${sent === 1 ? "change" : "changes"}`);
  }
}

/** Save now, or keep it on this device and send it when the connection returns. */
export async function write<T = any>(method: Op["method"], path: string, body: Record<string, any> | undefined, label: string): Promise<{ data?: T; queued: boolean }> {
  const queue = async () => {
    await enqueue(session.userId, method, path, body, label);
    await refreshQueueState();
    const registration = await navigator.serviceWorker?.getRegistration();
    await (registration as any)?.sync?.register("chronicle-sync").catch(() => {});
    return { queued: true };
  };
  // Anything already waiting goes first, so order is preserved.
  if (!navigator.onLine || useUI.getState().pending > 0) {
    const out = await queue();
    if (navigator.onLine) await syncNow();
    return out;
  }
  try {
    const data = await api<T>(method, path, body);
    void queryClient.invalidateQueries();
    return { data, queued: false };
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) return queue();
    throw error;
  }
}

export async function upload(file: File): Promise<{ id: string; url: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject()), "image/jpeg", 0.85));
  const form = new FormData();
  form.append("file", blob, "image.jpg");
  return api("POST", "/images", form);
}
