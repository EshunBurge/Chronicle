import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Editor } from "../components/Editor";
import { Button, Field, Input, Loading, Query, Select } from "../components/ui";
import { get, write } from "../lib/api";
import { drafts } from "../lib/cache";
import { isoDay, MOODS } from "../lib/format";
import { useApi } from "../lib/hooks";
import { useUI } from "../lib/store";
import type { Journal, Media } from "../lib/types";

interface Draft { title: string; body_html: string; when: string; mood: string; tags: string; media: Pick<Media, "id" | "title">[]; version?: number }

const local = (d: Date) => `${isoDay(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const fromRecord = (j?: Journal): Draft => ({
  title: j?.title ?? "", body_html: j?.body_html ?? "", when: local(j ? new Date(j.entry_at) : new Date()),
  mood: j?.mood ?? "", tags: j?.tags.join(", ") ?? "", media: j?.media ?? [], version: j?.version,
});

export default function JournalEditor() {
  const { id } = useParams();
  const isNew = id === "new";
  const query = useApi<Journal>(["journal", "entry", id], `/journal/${id}`, !isNew);
  if (isNew) return <Form key="new" />;
  return <Query query={query}>{(entry) => <Form key={entry.id} record={entry} />}</Query>;
}

function Form({ record }: { record?: Journal }) {
  const navigate = useNavigate();
  const say = useUI((s) => s.say);
  const key = `journal:${record?.id ?? "new"}`;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [find, setFind] = useState("");
  const [matches, setMatches] = useState<Media[]>([]);
  const dirty = useRef(false);
  useEffect(() => { void drafts.get<Draft>(key).then((d) => setDraft(d ?? fromRecord(record))); }, [key]);
  useEffect(() => { if (draft && dirty.current) void drafts.set(key, draft); }, [draft, key]);
  useEffect(() => {
    if (find.trim().length < 2) return setMatches([]);
    const t = setTimeout(() => get<{ media: Media[] }>(`/search?q=${encodeURIComponent(find.trim())}`).then((r) => setMatches(r.media)).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [find]);
  if (!draft) return <Loading />;
  const set = (p: Partial<Draft>) => { dirty.current = true; setDraft((d) => ({ ...d!, ...p })); };

  const payload = () => ({
    title: draft.title, body_html: draft.body_html, entry_at: new Date(draft.when).toISOString(), mood: draft.mood,
    tags: draft.tags.split(",").filter((t) => t.trim()), media_ids: draft.media.map((m) => m.id),
  });

  async function save(asCopy = false) {
    if (!draft!.title && !draft!.body_html) return setError("Write a title or a few words first.");
    try {
      const label = `Journal entry “${draft!.title || "Untitled"}”`;
      const result = record && !asCopy
        ? await write("PATCH", `/journal/${record.id}`, { ...payload(), version: draft!.version }, label)
        : await write("POST", "/journal", { ...payload(), id: crypto.randomUUID() }, label);
      await drafts.drop(key);
      say(result.queued ? "Saved on this device. It will sync later." : "Entry saved");
      navigate("/journal");
    } catch (e: any) {
      setError(e.status === 409 ? "This entry was changed on another device. Your text is kept here." : e.message);
    }
  }

  return (
    <form className="mx-auto grid max-w-2xl gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Link to="/journal" className="text-sm text-accent underline">All entries</Link>
      <h1 className="sr-only">{record ? "Edit journal entry" : "New journal entry"}</h1>
      <input aria-label="Entry title" placeholder="Title" className="w-full border-b border-rule bg-transparent py-2 font-display text-4xl outline-none focus:border-accent" value={draft.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
      <Editor label="Journal entry" value={draft.body_html} onChange={(body_html) => set({ body_html })} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Date and time"><Input type="datetime-local" required value={draft.when} onChange={(e) => set({ when: e.target.value })} /></Field>
        <Field label="Mood"><Select value={draft.mood} onChange={(e) => set({ mood: e.target.value })}><option value="">None</option>{MOODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Tags"><Input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} /></Field>
      </div>
      <div>
        <Field label="Link something from your library"><Input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        {matches.filter((m) => !draft.media.some((x) => x.id === m.id)).map((m) => <Button key={m.id} size="sm" className="mr-2 mt-2" onClick={() => { set({ media: [...draft.media, m] }); setFind(""); }}>{m.title}</Button>)}
        <div className="mt-2 flex flex-wrap gap-2">{draft.media.map((m) => (
          <span key={m.id} className="inline-flex items-center gap-2 rounded-full border border-accent px-3 py-1 text-sm"><Link to={`/media/${m.id}`}>{m.title}</Link>
            <button type="button" aria-label={`Unlink ${m.title}`} onClick={() => set({ media: draft.media.filter((x) => x.id !== m.id) })}>×</button></span>
        ))}</div>
      </div>
      <p className="text-xs text-muted">Private. Drafts save on this device as you type.</p>
      {error && <p role="alert" className="text-sm text-mark">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {record && <Button variant="danger" className="mr-auto" onClick={async () => {
          if (!confirm("Delete this entry? This cannot be undone.")) return;
          await write("DELETE", `/journal/${record.id}`, undefined, "Delete journal entry").catch((e) => say(e.message));
          await drafts.drop(key); navigate("/journal");
        }}>Delete</Button>}
        {error.includes("another device") && <Button onClick={() => save(true)}>Save mine as a new entry</Button>}
        <Button variant="ghost" onClick={async () => { await drafts.drop(key); navigate("/journal"); }}>Discard draft</Button>
        <Button type="submit" variant="primary">Save entry</Button>
      </div>
    </form>
  );
}
