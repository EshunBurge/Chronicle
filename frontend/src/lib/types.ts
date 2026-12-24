export const MEDIA_TYPES = ["book", "movie", "tv", "album", "podcast", "game", "documentary", "custom"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];
export const STATUSES = ["want", "current", "completed", "paused", "abandoned"] as const;
export type Status = (typeof STATUSES)[number];

export interface Media {
  id: string; type: MediaType; custom_type: string; title: string; creator: string; year: number | null;
  genres: string[]; cover: string; cover_url: string; cover_image_id: string | null;
  provider: string | null; external_id: string | null;
  details: {
    description?: string; pages?: number; isbn?: string; publisher?: string; runtime?: number; cast?: string[];
    tracks?: string[]; platforms?: string[]; platform?: string; episode_title?: string; episode_number?: string;
    release_date?: string; seasons?: { season: number; episodes: number }[];
  };
}
export interface Reflection {
  id: string; experience_id: string; title: string; body_html: string; body_text: string; entry_date: string;
  mood: string; prompt: string; private_notes: string; quotes: string[]; spoiler: boolean; version: number;
  media?: Media;
}
export interface Episode { id: string; season: number; episode: number; title: string; watched_on: string | null }
export interface Experience {
  id: string; media: Media; status: Status; status_note: string; started_on: string | null;
  finished_on: string | null; rating: number | null; favorite: boolean; is_repeat: boolean; review: string;
  review_public: boolean; progress: number | null; progress_total: number | null; tags: string[];
  version: number; created_at: string; episodes: Episode[]; reflections: Reflection[];
}
export interface Journal {
  id: string; title: string; body_html: string; body_text: string; entry_at: string; mood: string;
  tags: string[]; media: Media[]; version: number;
}
export interface Collection {
  id: string; title: string; description: string; is_public: boolean; cover: string;
  cover_image_id: string | null; items: Media[];
}
export interface Profile {
  email: string; display_name: string; username: string; bio: string; avatar: string;
  favorite_categories: MediaType[]; favorite_genres: string[]; is_public: boolean; onboarded: boolean;
  rating_scale: "5" | "10" | "none"; status_labels: Partial<Record<Status, string>>;
  notifications: Record<"reading_reminder" | "weekly_reflection" | "monthly_recap" | "want_list", boolean>;
  push_public_key: string; joined: string; total_experiences: number; favorites: Partial<Record<MediaType, Media[]>>;
}
export interface Page<T> { items: T[]; total: number; page: number; has_more: boolean }
export interface Found {
  type: MediaType; provider: string; external_id: string; title: string; creator: string; year: number | null;
  cover_url: string; genres: string[]; details: Media["details"];
}
export interface Stats {
  year: number | null;
  totals: { entries: number; completed: Partial<Record<MediaType, number>>; reflections: number; favorites: number; abandoned: number; pages_read: number };
  monthly: { month: string; count: number }[]; yearly: { name: string; count: number }[];
  categories: { name: MediaType; count: number }[]; genres: { name: string; count: number }[];
  top_rated_genres: { name: string; average: number; count: number }[];
  average_ratings: { month: string; average: number }[]; movies_by_release_year: { name: string; count: number }[];
  years: number[]; highlights: Experience[]; insights: string[];
}
export interface CalendarEvent {
  date: string; at?: string; kind: "started" | "finished" | "episode" | "reflection" | "journal";
  link: string; detail: string; media: Media | null;
}
