import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, upload, write } from "../lib/api";
import { CREATOR_LABEL, isoDay, statusLabel, textToHtml, TYPE_LABEL, typeLabel } from "../lib/format";
import { useProfile } from "../lib/hooks";
import { useUI } from "../lib/store";
import { MEDIA_TYPES, STATUSES, type Found, type Media, type MediaType, type Status } from "../lib/types";
import { Cover, Stars } from "./media";
import { Button, Check, Chip, Dialog, Field, Input, Select, Textarea } from "./ui";

type Choice = { kind: "library"; media: Media } | { kind: "new"; media: Partial<Found> & { type: MediaType; title: string } };

export default function LogDialog() {
  const request = useUI((s) => s.log);
  return request ? <Flow /> : null;
}

function Flow() {
  const { log, closeLog, say, online } = useUI();
  const [type, setType] = useState<MediaType>((log?.media?.type ?? log?.type ?? "book") as MediaType);
  const [choice, setChoice] = useState<Choice | null>(log?.media ? { kind: "library", media: log.media } : null);
  const [manual, setManual] = useState(false);
  return (
    <Dialog title={choice ? "Your experience" : "Log something"} onClose={closeLog}>
      {choice ? (
        <Details choice={choice} initialStatus={(log?.status as Status) ?? "completed"} onBack={log?.media ? undefined : () => setChoice(null)} onDone={(message) => { say(message); closeLog(); }} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Kind of media">
            {MEDIA_TYPES.map((t) => <Chip key={t} active={t === type} onClick={() => { setType(t); setManual(false); }}>{TYPE_LABEL[t]}</Chip>)}
          </div>
          {manual || type === "custom" || !online
            ? <Manual type={type} onPick={(media) => setChoice({ kind: "new", media })} />
            : <Search type={type} onPick={setChoice} />}
          {type !== "custom" && online && <Button variant="link" className="mt-4" onClick={() => setManual(!manual)}>{manual ? "Search instead" : "Can't find it? Add it by hand"}</Button>}
          {!online && <p className="mt-3 text-sm text-muted">You are offline, so add it by hand. It will sync later.</p>}
        </>
      )}
    </Dialog>
  );
}

function Search({ type, onPick }: { type: MediaType; onPick(c: Choice): void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 450); return () => clearTimeout(t); }, [text]);
  const search = useQuery({
    queryKey: ["search", "media", type, q], enabled: q.length > 1,
    queryFn: () => api<{ library: Media[]; results: Found[]; source: string | null; message: string }>("GET", `/media/search?type=${type}&q=${encodeURIComponent(q)}`),
  });
  const row = (key: string, media: Parameters<typeof Cover>[0]["media"], sub: string, pick: () => void) => (
    <li key={key}><button type="button" onClick={pick} className="flex w-full items-center gap-3 border-b border-rule py-2 text-left hover:bg-sheet">
      <Cover media={media} className="w-10" />
      <span className="min-w-0"><span className="block truncate font-medium">{media.title}</span><span className="block truncate text-sm text-muted">{sub}</span></span>
    </button></li>
  );
  const data = search.data;
  return (
    <div>
      <Input autoFocus type="search" aria-label={`Search for a ${TYPE_LABEL[type].toLowerCase()}`} placeholder={`Search by title${type === "book" ? " or author" : ""}`} value={text} onChange={(e) => setText(e.target.value)} />
      <div aria-live="polite" className="mt-3">
        {search.isFetching && <p className="text-sm text-muted">Searching…</p>}
        {search.error && <p className="text-sm text-mark">{(search.error as Error).message}</p>}
        {data?.message && <p className="text-sm text-muted">{data.message}</p>}
        {data && data.library.length > 0 && <><p className="mt-2 text-sm font-medium">Already in your library</p>
          <ul>{data.library.map((m) => row(m.id, m, m.creator || typeLabel(m), () => onPick({ kind: "library", media: m })))}</ul></>}
        {data && data.results.length > 0 && <>
          <ul className="max-h-[45dvh] overflow-y-auto">{data.results.map((r) => row(`${r.provider}-${r.external_id}`, { ...r, cover: r.cover_url }, [r.creator, r.year].filter(Boolean).join(", "), () => onPick({ kind: "new", media: r })))}</ul>
          <p className="mt-2 text-xs text-muted">Data from {data.source}</p></>}
        {data && !data.message && !data.results.length && !data.library.length && <p className="text-sm text-muted">No matches. Try fewer words, or add it by hand.</p>}
      </div>
    </div>
  );
}

function Manual({ type, onPick }: { type: MediaType; onPick(m: Partial<Found> & { type: MediaType; title: string; custom_type?: string; cover_image_id?: string; cover?: string }): void }) {
  const say = useUI((s) => s.say);
  const [f, setF] = useState({ title: "", creator: "", year: "", custom_type: "", genres: "", extra: "" });
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const extra = { book: ["pages", "Page count"], movie: ["runtime", "Runtime in minutes"], documentary: ["runtime", "Runtime in minutes"], game: ["platform", "Platform"], podcast: ["episode_title", "Episode title"] }[type as "book"];
  return (
    <form className="grid gap-3" onSubmit={(e) => {
      e.preventDefault();
      if (!f.title.trim()) return;
      const value = extra && f.extra ? (["pages", "runtime"].includes(extra[0]) ? Number(f.extra) || undefined : f.extra) : undefined;
      onPick({ type, title: f.title.trim(), creator: f.creator.trim(), year: f.year ? Number(f.year) : null,
        genres: f.genres.split(",").map((g) => g.trim()).filter(Boolean), details: value ? { [extra![0]]: value } : {},
        ...(type === "custom" ? { custom_type: f.custom_type.trim() } : {}),
        ...(image ? { cover_image_id: image.id, cover: image.url } : {}) });
    }}>
      {type === "custom" && <Field label="Category, such as Theatre or Exhibition"><Input maxLength={40} {...bind("custom_type")} /></Field>}
      <Field label="Title"><Input required maxLength={500} autoFocus {...bind("title")} /></Field>
      <div className="grid grid-cols-[1fr_6rem] gap-3">
        <Field label={CREATOR_LABEL[type]}><Input {...bind("creator")} /></Field>
        <Field label="Year"><Input type="number" min={0} max={3000} {...bind("year")} /></Field>
      </div>
      <Field label="Genres, separated by commas"><Input {...bind("genres")} /></Field>
      {extra && <Field label={extra[1]}><Input {...bind("extra")} /></Field>}
      <Field label="Artwork, optional"><input type="file" accept="image/*" disabled={!navigator.onLine} onChange={async (e) => {
        const file = e.target.files?.[0];
        if (file) upload(file).then(setImage).catch(() => say("That image could not be uploaded."));
      }} /></Field>
      <Button type="submit" variant="primary">Continue</Button>
    </form>
  );
}

function Details({ choice, initialStatus, onBack, onDone }: { choice: Choice; initialStatus: Status; onBack?(): void; onDone(message: string): void }) {
  const profile = useProfile().data;
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>(initialStatus);
  const [started, setStarted] = useState(initialStatus === "current" ? isoDay() : "");
  const [finished, setFinished] = useState(initialStatus === "completed" ? isoDay() : "");
  const [rating, setRating] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const media = choice.media as Media;

  async function save(open: boolean) {
    setBusy(true); setError("");
    const experienceId = crypto.randomUUID();
    const mediaId = choice.kind === "library" ? choice.media.id : crypto.randomUUID();
    const body: Record<string, any> = {
      id: experienceId, status, started_on: started || null, finished_on: finished || null, rating, favorite,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
    if (choice.kind === "library") body.media_id = mediaId;
    else {
      const { type, custom_type, title, creator, year, genres, cover_url, cover_image_id, provider, external_id, details } = choice.media as any;
      body.media = { id: mediaId, type, custom_type, title, creator, year, genres, cover_url, cover_image_id, provider, external_id, details };
    }
    try {
      const result = await write("POST", "/experiences", body, `Log “${media.title}”`);
      if (text.trim()) {
        await write("POST", "/reflections", { id: crypto.randomUUID(), experience_id: experienceId, entry_date: isoDay(), body_html: textToHtml(text) }, `Reflection on “${media.title}”`);
      }
      onDone(result.queued ? "Saved on this device. It will sync when you're online." : "Added to your Chronicle");
      if (open && !result.queued) navigate(`/media/${(result.data as { media: Media }).media.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <div className="flex items-center gap-3">
        <Cover media={{ ...media, cover: media.cover ?? media.cover_url ?? "" }} className="w-14" />
        <div><h3>{media.title}</h3><p className="text-sm text-muted">{media.creator}</p></div>
      </div>
      <Field label="Status">
        <Select value={status} onChange={(e) => {
          const next = e.target.value as Status;
          setStatus(next);
          setFinished(next === "completed" ? isoDay() : "");
          if (next === "current" && !started) setStarted(isoDay());
          if (next === "want") setStarted("");
        }}>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, profile)}</option>)}</Select>
      </Field>
      {status !== "want" && <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Started"><Input type="date" value={started} onChange={(e) => setStarted(e.target.value)} /></Field>
          <Field label="Finished"><Input type="date" value={finished} min={started || undefined} onChange={(e) => setFinished(e.target.value)} /></Field>
        </div>
        <Stars value={rating} onChange={setRating} scale={profile?.rating_scale} />
        <Field label="A first thought, optional"><Textarea rows={3} className="font-reading" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </>}
      <Field label="Tags, separated by commas"><Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="family, summer" /></Field>
      <Check label="Favorite" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
      {error && <p role="alert" className="text-sm text-mark">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {onBack && <Button variant="ghost" className="mr-auto" onClick={onBack}>Back</Button>}
        <Button disabled={busy} onClick={() => save(true)}>Save and open</Button>
        <Button type="submit" variant="primary" disabled={busy}>Save</Button>
      </div>
    </form>
  );
}
