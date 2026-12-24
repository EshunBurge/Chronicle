import { Heart, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Cover, Stars } from "../components/media";
import ReflectionForm from "../components/ReflectionForm";
import { Button, Check, Dialog, Field, Input, Query, Select, Textarea } from "../components/ui";
import { api, queryClient, write } from "../lib/api";
import { CREATOR_LABEL, fmtDate, isoDay, ratingText, statusLabel, typeLabel } from "../lib/format";
import { useApi, useCollections, useProfile } from "../lib/hooks";
import { useUI } from "../lib/store";
import { STATUSES, type Collection, type Experience, type Media, type Reflection, type Status } from "../lib/types";

export default function MediaPage() {
  const { id } = useParams();
  const query = useApi<Media & { experiences: Experience[] }>(["media", id], `/media/${id}`);
  return <Query query={query}>{(media) => <View media={media} />}</Query>;
}

function View({ media }: { media: Media & { experiences: Experience[] } }) {
  const { openLog, say } = useUI();
  const navigate = useNavigate();
  const collections = useCollections().data ?? [];
  const [editing, setEditing] = useState(false);
  const d = media.details;
  const facts = [
    media.year && ["Released", String(media.year)], d.publisher && ["Publisher", d.publisher], d.pages && ["Pages", String(d.pages)],
    d.isbn && ["ISBN", d.isbn], d.runtime && ["Runtime", `${d.runtime} minutes`], (d.platforms?.length || d.platform) && ["Platform", d.platforms?.join(", ") ?? d.platform!],
    d.episode_title && ["Episode", d.episode_title], d.cast?.length && ["Cast", d.cast.join(", ")], media.genres.length && ["Genres", media.genres.join(", ")],
  ].filter(Boolean) as [string, string][];
  const source = { openlibrary: "Open Library", tmdb: "TMDB", musicbrainz: "MusicBrainz and Cover Art Archive", itunes: "Apple", "apple-charts": "Apple", igdb: "IGDB" }[media.provider as "tmdb"];

  async function toggleCollection(cid: string, has: boolean) {
    // Tick the box at once (and while offline); the server's answer refreshes it.
    queryClient.setQueryData<Collection[]>(["collections"], (list) => list?.map((c) => c.id !== cid ? c :
      { ...c, items: has ? c.items.filter((m) => m.id !== media.id) : [...c.items, media] }));
    const result = await write(has ? "DELETE" : "PUT", `/collections/${cid}/items/${media.id}`, undefined, `Update collection for “${media.title}”`)
      .catch((e) => { say(e.message); void queryClient.invalidateQueries({ queryKey: ["collections"] }); });
    if (result) say(result.queued ? "Will update when you're online" : has ? "Removed from collection" : "Added to collection");
  }

  return (
    <article>
      <header className="mb-10 flex flex-col gap-6 border-b border-rule pb-8 sm:flex-row">
        <Cover media={media} className="w-40 self-start sm:w-52" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">{typeLabel(media)}</p>
          <h1>{media.title}</h1>
          {media.creator && <p className="mt-1 font-display text-2xl italic text-muted">{media.creator}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => openLog({ media })}><Plus size={16} />Log it again</Button>
            <Button onClick={() => setEditing(true)}><Pencil size={15} />Edit details</Button>
          </div>
          {d.description && <p className="prose-journal mt-4 line-clamp-5 text-base! text-muted">{d.description}</p>}
          <dl className="mt-4 grid grid-cols-[6rem_1fr] gap-y-1 text-sm">{facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}</dl>
          {d.tracks?.length ? <details className="mt-3 text-sm"><summary>Track list ({d.tracks.length})</summary><ol className="ml-6 mt-2 list-decimal">{d.tracks.map((t, i) => <li key={i}>{t}</li>)}</ol></details> : null}
          {source && <p className="mt-3 text-xs text-muted">Metadata from {source}.{media.provider === "tmdb" && " This product uses the TMDB API but is not endorsed or certified by TMDB."}</p>}
        </div>
      </header>

      {media.experiences.length === 0 && <p className="mb-8 text-muted">You have not logged this yet.</p>}
      {media.experiences.map((e) => <Entry key={e.id} entry={e} media={media} />)}

      <section className="mb-10">
        <h3 className="mb-2">Collections</h3>
        {collections.length ? <div className="flex flex-wrap gap-4">{collections.map((c) => {
          const has = c.items.some((m) => m.id === media.id);
          return <Check key={c.id} label={c.title} checked={has} onChange={() => toggleCollection(c.id, has)} />;
        })}</div> : <p className="text-sm text-muted">Create a collection to file this under.</p>}
      </section>
      <Button variant="danger" onClick={async () => {
        if (!confirm(`Delete “${media.title}” with every experience and reflection attached to it? This cannot be undone.`)) return;
        try { await api("DELETE", `/media/${media.id}`); await queryClient.invalidateQueries(); navigate("/chronicle"); say("Deleted"); }
        catch (e) { say((e as Error).message); }
      }}><Trash2 size={15} />Delete this title</Button>
      {editing && <EditMedia media={media} onClose={() => setEditing(false)} />}
    </article>
  );
}

function EditMedia({ media, onClose }: { media: Media; onClose(): void }) {
  const [f, setF] = useState({ title: media.title, creator: media.creator, year: media.year?.toString() ?? "", genres: media.genres.join(", ") });
  const [error, setError] = useState("");
  const bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) });
  return (
    <Dialog title="Edit details" onClose={onClose}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        try {
          await write("PATCH", `/media/${media.id}`, { title: f.title, creator: f.creator, year: f.year ? Number(f.year) : null, genres: f.genres.split(",").filter((g) => g.trim()) }, `Edit “${f.title}”`);
          onClose();
        } catch (err) { setError((err as Error).message); }
      }}>
        <Field label="Title"><Input required {...bind("title")} /></Field>
        <Field label={CREATOR_LABEL[media.type]}><Input {...bind("creator")} /></Field>
        <Field label="Year"><Input type="number" {...bind("year")} /></Field>
        <Field label="Genres"><Input {...bind("genres")} /></Field>
        {error && <p role="alert" className="text-sm text-mark">{error}</p>}
        <Button type="submit" variant="primary">Save changes</Button>
      </form>
    </Dialog>
  );
}

function Entry({ entry, media }: { entry: Experience; media: Media }) {
  const profile = useProfile().data;
  const { say } = useUI();
  const [writing, setWriting] = useState<Reflection | "new" | null>(null);
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState<string[]>([]);
  const dates = [entry.started_on && `Started ${fmtDate(entry.started_on)}`, entry.finished_on && `Finished ${fmtDate(entry.finished_on)}`].filter(Boolean).join(", ");
  const patch = (body: object) => write("PATCH", `/experiences/${entry.id}`, { version: entry.version, ...body }, `Update “${media.title}”`)
    .then((r) => r.queued && say("Will update when you're online")).catch((e) => say(e.message));

  return (
    <section className="mb-12 border-l-2 border-accent pl-4 sm:pl-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2>{statusLabel(entry.status, profile)}{entry.is_repeat ? ", again" : ""}</h2>
        <span className="text-sm text-muted">{dates || `Added ${fmtDate(entry.created_at)}`}</span>
        {entry.rating != null && <span className="text-accent">{ratingText(entry.rating, profile?.rating_scale)}</span>}
        <Button variant="ghost" size="icon" className="ml-auto" aria-label="Favorite" aria-pressed={entry.favorite} onClick={() => patch({ favorite: !entry.favorite })}>
          <Heart size={18} className={entry.favorite ? "fill-mark text-mark" : ""} /></Button>
      </div>
      {entry.tags.length > 0 && <p className="mt-1 flex flex-wrap gap-2 text-xs">{entry.tags.map((t) => <span key={t} className="rounded-full border border-rule px-2 py-0.5">{t}</span>)}</p>}
      {entry.status_note && <p className="mt-2 text-sm text-muted">Why: {entry.status_note}</p>}
      {entry.review && <p className="prose-journal mt-3 whitespace-pre-wrap">{entry.review}</p>}
      {(media.type === "tv" || media.type === "podcast") && <Episodes entry={entry} media={media} />}

      {entry.reflections.map((r) => writing && writing !== "new" && writing.id === r.id ? (
        <div key={r.id} className="mt-4"><ReflectionForm experienceId={entry.id} type={media.type} record={writing} title={media.title} onClose={() => setWriting(null)} /></div>
      ) : (
        <div key={r.id} className="mt-6 border-t border-rule pt-4">
          <p className="text-xs text-muted">{fmtDate(r.entry_date)}{r.mood && `, feeling ${r.mood.toLowerCase()}`}</p>
          {r.title && <h3>{r.title}</h3>}
          {r.prompt && <p className="font-display text-xl italic text-muted">{r.prompt}</p>}
          {r.spoiler && !shown.includes(r.id) ? <Button size="sm" onClick={() => setShown([...shown, r.id])}>Contains spoilers. Show it</Button> : <>
            {/* body_html is sanitized by the server before it is stored */}
            <div className="prose-journal mt-2" dangerouslySetInnerHTML={{ __html: r.body_html }} />
            {r.quotes.map((q, i) => <blockquote key={i} className="my-3 border-l-2 border-mark pl-4 font-display text-2xl italic">{q}</blockquote>)}
            {r.private_notes && <p className="mt-2 whitespace-pre-wrap bg-sheet p-3 text-sm">Private note: {r.private_notes}</p>}
          </>}
          <div className="flex gap-4">
            <Button variant="link" onClick={() => setWriting(r)}>Edit reflection</Button>
            <Button variant="link" className="text-mark" onClick={() => confirm("Delete this reflection? This cannot be undone.") &&
              write("DELETE", `/reflections/${r.id}`, undefined, "Delete reflection").catch((e) => say(e.message))}>Delete</Button>
          </div>
        </div>
      ))}

      <div className="mt-5">
        {writing === "new" ? <ReflectionForm experienceId={entry.id} type={media.type} title={media.title} onClose={() => setWriting(null)} /> :
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => setWriting("new")}>Write a reflection</Button>
            <Button size="sm" onClick={() => setEditing(true)}>Edit experience</Button>
          </div>}
      </div>
      {editing && <EditEntry entry={entry} media={media} onClose={() => setEditing(false)} />}
    </section>
  );
}

function Episodes({ entry, media }: { entry: Experience; media: Media }) {
  const last = entry.episodes.at(-1);
  const [season, setSeason] = useState(last?.season ?? 1);
  const [episode, setEpisode] = useState((last?.episode ?? 0) + 1);
  const [title, setTitle] = useState("");
  const say = useUI((s) => s.say);
  return (
    <details className="mt-3" open={entry.status === "current"}>
      <summary className="text-sm font-medium">Episodes logged ({entry.episodes.length})</summary>
      {media.details.seasons && <p className="mt-2 text-xs text-muted">{media.details.seasons.map((s) => `Season ${s.season}: ${entry.episodes.filter((x) => x.season === s.season).length} of ${s.episodes}`).join(". ")}</p>}
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
        e.preventDefault();
        await write("POST", `/experiences/${entry.id}/episodes`, { season, episode, title, watched_on: isoDay() }, `Episode of “${media.title}”`).catch((err) => say(err.message));
        setEpisode(episode + 1); setTitle("");
      }}>
        <Field label="Season" className="w-20"><Input type="number" min={0} value={season} onChange={(e) => setSeason(Number(e.target.value))} /></Field>
        <Field label="Episode" className="w-20"><Input type="number" min={0} value={episode} onChange={(e) => setEpisode(Number(e.target.value))} /></Field>
        <Field label="Title, optional" className="flex-1"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Button type="submit">Log episode</Button>
      </form>
      <ul className="mt-2 text-sm">{entry.episodes.map((x) => (
        <li key={x.id} className="flex items-center gap-3 border-b border-rule py-1">
          <span>S{x.season} E{x.episode}</span><span className="min-w-0 flex-1 truncate">{x.title}</span><span className="text-muted">{fmtDate(x.watched_on)}</span>
          <Button variant="ghost" size="sm" aria-label={`Remove season ${x.season} episode ${x.episode}`} onClick={() => write("DELETE", `/experiences/${entry.id}/episodes/${x.id}`, undefined, "Remove episode").catch((e) => say(e.message))}><Trash2 size={14} /></Button>
        </li>
      ))}</ul>
    </details>
  );
}

function EditEntry({ entry, media, onClose }: { entry: Experience; media: Media; onClose(): void }) {
  const profile = useProfile().data;
  const say = useUI((s) => s.say);
  const [f, setF] = useState({
    status: entry.status, started_on: entry.started_on ?? "", finished_on: entry.finished_on ?? "", rating: entry.rating,
    review: entry.review, review_public: entry.review_public, status_note: entry.status_note, is_repeat: entry.is_repeat,
    progress: entry.progress?.toString() ?? "", progress_total: (entry.progress_total ?? media.details.pages)?.toString() ?? "", tags: entry.tags.join(", "),
  });
  const [error, setError] = useState("");
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <Dialog title="Edit experience" onClose={onClose}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await write("PATCH", `/experiences/${entry.id}`, {
            ...f, version: entry.version, started_on: f.started_on || null, finished_on: f.finished_on || null,
            progress: num(f.progress), progress_total: num(f.progress_total), tags: f.tags.split(",").filter((t) => t.trim()),
          }, `Edit experience of “${media.title}”`);
          say(r.queued ? "Saved on this device" : "Changes saved");
          onClose();
        } catch (err) { setError((err as Error).message); }
      }}>
        <Field label="Status"><Select value={f.status} onChange={(e) => {
          const status = e.target.value as Status;
          set({ status, finished_on: status === "completed" && !f.finished_on ? isoDay() : f.finished_on, started_on: status === "current" && !f.started_on ? isoDay() : f.started_on });
        }}>{STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s, profile)}</option>)}</Select></Field>
        {(f.status === "abandoned" || f.status === "paused") && <Field label="Why? Optional"><Input value={f.status_note} onChange={(e) => set({ status_note: e.target.value })} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Started"><Input type="date" value={f.started_on} onChange={(e) => set({ started_on: e.target.value })} /></Field>
          <Field label="Finished"><Input type="date" value={f.finished_on} onChange={(e) => set({ finished_on: e.target.value })} /></Field>
          <Field label={media.type === "book" ? "Current page" : "Progress"}><Input type="number" min={0} value={f.progress} onChange={(e) => set({ progress: e.target.value })} /></Field>
          <Field label={media.type === "book" ? "Total pages" : "Out of"}><Input type="number" min={0} value={f.progress_total} onChange={(e) => set({ progress_total: e.target.value })} /></Field>
        </div>
        <Stars value={f.rating} onChange={(rating) => set({ rating })} scale={profile?.rating_scale} />
        <Field label="Review, optional"><Textarea rows={4} value={f.review} onChange={(e) => set({ review: e.target.value })} /></Field>
        <Check label="Show this review on my public profile" checked={f.review_public} onChange={(e) => set({ review_public: e.target.checked })} />
        <Check label="This was a rewatch, reread or replay" checked={f.is_repeat} onChange={(e) => set({ is_repeat: e.target.checked })} />
        <Field label="Tags"><Input value={f.tags} onChange={(e) => set({ tags: e.target.value })} /></Field>
        {error && <p role="alert" className="text-sm text-mark">{error}</p>}
        <div className="flex justify-between">
          <Button variant="danger" onClick={() => confirm("Delete this experience and its reflections? This cannot be undone.") &&
            write("DELETE", `/experiences/${entry.id}`, undefined, `Delete experience of “${media.title}”`).then(onClose).catch((e) => setError(e.message))}>Delete</Button>
          <Button type="submit" variant="primary">Save changes</Button>
        </div>
      </form>
    </Dialog>
  );
}
