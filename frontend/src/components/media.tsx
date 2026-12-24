import { Heart } from "lucide-react";
import { Link } from "react-router-dom";
import { fmtDate, ratingText, statusLabel, typeLabel } from "../lib/format";
import { useProfile } from "../lib/hooks";
import type { Experience, Media, Profile } from "../lib/types";
import { cn } from "./ui";

/** Artwork, or a typeset jacket when there is none. Shape follows the medium. */
export function Cover({ media, className }: { media: Pick<Media, "title" | "type" | "cover">; className?: string }) {
  let hue = 0;
  for (const c of media.title) hue = (hue * 31 + c.codePointAt(0)!) % 360;
  const shape = media.type === "album" || media.type === "podcast" ? "aspect-square" : "aspect-[2/3]";
  return (
    <div className={cn("relative shrink-0 overflow-hidden rounded-sm shadow-sm", shape, className)} style={{ background: `hsl(${hue} 22% 30%)` }}>
      <span aria-hidden className="absolute inset-0 flex items-end overflow-hidden p-[10%] font-display text-[clamp(.55rem,1.1em,1.25rem)] italic leading-tight text-white/90">{media.title}</span>
      {media.cover && <img src={media.cover} alt="" loading="lazy" decoding="async" className="relative h-full w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />}
    </div>
  );
}

export function Stars({ value, onChange, scale = "5" }: { value: number | null; onChange(v: number | null): void; scale?: Profile["rating_scale"] }) {
  if (scale === "none") return null;
  const steps = scale === "10" ? 10 : 5;
  const factor = 10 / steps;
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-muted">Rating, optional</legend>
      <div className="flex flex-wrap items-center">
        {Array.from({ length: steps }, (_, i) => (i + 1) * factor).map((n) => (
          <button key={n} type="button" aria-label={`Rate ${n / factor} out of ${steps}`} aria-pressed={value === n}
            className={cn(scale === "10" ? "h-9 w-8 rounded-md text-sm" : "px-1 text-2xl",
              scale === "10" ? (value === n ? "bg-accent text-on-accent" : "hover:bg-rule/50") : value && n <= value ? "text-accent" : "text-rule")}
            onClick={() => onChange(value === n ? null : n)}>
            {scale === "10" ? n : "★"}
          </button>
        ))}
        {value != null && <button type="button" className="ml-2 text-sm text-muted underline" onClick={() => onChange(null)}>Clear</button>}
      </div>
    </fieldset>
  );
}

export function Tile({ media, note, to }: { media: Media; note?: string; to?: string }) {
  return (
    <Link to={to ?? `/media/${media.id}`} className="group block min-w-0">
      <Cover media={media} className="w-full transition-transform group-hover:-translate-y-1" />
      <p className="mt-2 line-clamp-2 font-display text-lg leading-tight">{media.title}</p>
      <p className="truncate text-xs text-muted">{note ?? (media.creator || typeLabel(media))}</p>
    </Link>
  );
}
export const Shelf = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] items-end gap-x-5 gap-y-8">{children}</div>
);

export function EntryRow({ entry }: { entry: Experience }) {
  const profile = useProfile().data;
  const reflection = entry.reflections.at(-1);
  const preview = reflection?.spoiler ? "Reflection hidden: contains spoilers" : reflection?.body_text || entry.review;
  const date = entry.finished_on ?? entry.started_on ?? entry.created_at;
  return (
    <Link to={`/media/${entry.media.id}`} className="flex gap-4 border-b border-rule py-4 hover:bg-sheet">
      <Cover media={entry.media} className="w-14 self-start" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
          <span>{typeLabel(entry.media)}</span><span>{statusLabel(entry.status, profile)}</span><time>{fmtDate(date)}</time>
          {entry.is_repeat && <span>Again</span>}
        </p>
        <h3 className="flex items-center gap-2">{entry.media.title}{entry.favorite && <Heart size={14} className="shrink-0 fill-mark text-mark" aria-label="Favorite" />}</h3>
        {entry.rating != null && <p className="text-sm text-accent">{ratingText(entry.rating, profile?.rating_scale)}</p>}
        {preview && <p className="mt-1 line-clamp-2 font-reading text-[0.95rem] italic text-muted">{preview}</p>}
      </div>
    </Link>
  );
}
