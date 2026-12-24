import type { Media, MediaType, Profile, Status } from "./types";

export const TYPE_LABEL: Record<MediaType, string> = {
  book: "Book", movie: "Film", tv: "TV show", album: "Album", podcast: "Podcast", game: "Game",
  documentary: "Documentary", custom: "Custom",
};
export const CREATOR_LABEL: Record<MediaType, string> = {
  book: "Author", movie: "Director", tv: "Creators", album: "Artist", podcast: "Host or producer",
  game: "Developer", documentary: "Director", custom: "Creator",
};
const DEFAULT_STATUS: Record<Status, string> = {
  want: "Want to experience", current: "Currently experiencing", completed: "Completed",
  paused: "Paused", abandoned: "Abandoned",
};
export const MOODS = ["Calm", "Joyful", "Moved", "Curious", "Inspired", "Nostalgic", "Unsettled", "Sad", "Bored"];

export const statusLabel = (s: Status, profile?: Profile) => profile?.status_labels[s] || DEFAULT_STATUS[s];
export const typeLabel = (m: Pick<Media, "type" | "custom_type">) =>
  m.type === "custom" && m.custom_type ? m.custom_type : TYPE_LABEL[m.type];

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Noon avoids a date-only value sliding to the previous day in western time zones. */
export const asDate = (s: string) => new Date(s.length === 10 ? `${s}T12:00:00` : s);
export const fmtDate = (s: string | null | undefined, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) =>
  s ? asDate(s).toLocaleDateString(undefined, options) : "";

export function ratingText(rating: number | null, scale: Profile["rating_scale"] = "5") {
  if (!rating || scale === "none") return "";
  if (scale === "10") return `${rating}/10`;
  return "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "");
}

export function greeting(hour = new Date().getHours()) {
  return hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const textToHtml = (text: string) => text.split(/\n/).map((line) => `<p>${escape(line)}</p>`).join("");
