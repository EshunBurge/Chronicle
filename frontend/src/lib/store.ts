import { create } from "zustand";
import type { Media } from "./types";

export type Theme = "system" | "light" | "dark";
export interface LogRequest { type?: string; media?: Media; status?: string }

const readTheme = (): Theme => {
  try { return (localStorage.getItem("chronicle-theme") as Theme) || "system"; } catch { return "system"; }
};
export function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

interface UI {
  theme: Theme; setTheme(t: Theme): void;
  log: LogRequest | null; openLog(r?: LogRequest): void; closeLog(): void;
  toast: string; say(message: string): void;
  online: boolean; pending: number; problems: number;
  update: (() => void) | null;
  install: (() => void) | null;
}

let timer: ReturnType<typeof setTimeout>;
export const useUI = create<UI>((set) => ({
  theme: readTheme(),
  setTheme(theme) {
    try { localStorage.setItem("chronicle-theme", theme); } catch { /* preference only */ }
    applyTheme(theme);
    set({ theme });
  },
  log: null,
  openLog: (log = {}) => set({ log }),
  closeLog: () => set({ log: null }),
  toast: "",
  say(toast) {
    clearTimeout(timer);
    set({ toast });
    timer = setTimeout(() => set({ toast: "" }), 4000);
  },
  online: typeof navigator === "undefined" ? true : navigator.onLine,
  pending: 0,
  problems: 0,
  update: null,
  install: null,
}));
