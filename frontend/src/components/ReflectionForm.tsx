import { useEffect, useRef, useState } from "react";
import { write } from "../lib/api";
import { drafts } from "../lib/cache";
import { isoDay, MOODS } from "../lib/format";
import { promptsFor } from "../lib/prompts";
import { useUI } from "../lib/store";
import type { MediaType, Reflection } from "../lib/types";
import { Editor } from "./Editor";
import { Button, Check, Field, Input, Select, Textarea } from "./ui";

interface Draft {
  title: string; body_html: string; entry_date: string; mood: string; prompt: string; private_notes: string;
  quotes: string; spoiler: boolean; version?: number;
}
const fromRecord = (r?: Reflection): Draft => ({
  title: r?.title ?? "", body_html: r?.body_html ?? "", entry_date: r?.entry_date ?? isoDay(), mood: r?.mood ?? "",
  prompt: r?.prompt ?? "", private_notes: r?.private_notes ?? "", quotes: r?.quotes.join("\n\n") ?? "",
  spoiler: r?.spoiler ?? false, version: r?.version,
});

export default function ReflectionForm({ experienceId, type, record, title, onClose }: {
  experienceId: string; type: MediaType; record?: Reflection; title: string; onClose(): void;
}) {
  const say = useUI((s) => s.say);
  const key = `reflection:${record?.id ?? `new:${experienceId}`}`;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const dirty = useRef(false);

  useEffect(() => { void drafts.get<Draft>(key).then((saved) => setDraft(saved ?? fromRecord(record))); }, [key]);
  // Autosave on every change so nothing is lost offline or on a closed tab.
  useEffect(() => { if (draft && dirty.current) void drafts.set(key, draft); }, [draft, key]);
  if (!draft) return null;

  const set = (patch: Partial<Draft>) => { dirty.current = true; setDraft((d) => ({ ...d!, ...patch })); };
  const prompts = promptsFor(type);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { version, quotes, ...rest } = draft!;
    const body = { ...rest, quotes: quotes.split(/\n\s*\n/).map((q) => q.trim()).filter(Boolean) };
    if (!body.body_html && !body.private_notes && !body.quotes.length) return setError("Write something, add a quote or a note, then save.");
    try {
      const result = record
        ? await write("PATCH", `/reflections/${record.id}`, { ...body, version }, `Edit reflection on “${title}”`)
        : await write("POST", "/reflections", { ...body, id: crypto.randomUUID(), experience_id: experienceId }, `Reflection on “${title}”`);
      await drafts.drop(key);
      say(result.queued ? "Saved on this device. It will sync later." : "Reflection saved");
      onClose();
    } catch (err: any) {
      if (err.status === 409) {
        // Keep the person's text. Offer it as a second reflection next to the newer one.
        setError("This reflection was changed on another device. Your text is kept here.");
      } else setError(err.message);
    }
  }

  async function saveCopy() {
    const { version, quotes, ...rest } = draft!;
    await write("POST", "/reflections", { ...rest, id: crypto.randomUUID(), experience_id: experienceId, quotes: quotes.split(/\n\s*\n/).filter(Boolean) }, `Copy of reflection on “${title}”`);
    await drafts.drop(key);
    say("Saved as a separate reflection");
    onClose();
  }

  return (
    <form onSubmit={save} className="grid gap-4 border border-rule bg-sheet p-4 sm:p-6">
      <Field label="Writing prompt, if it helps">
        <Select value={draft.prompt} onChange={(e) => set({ prompt: e.target.value })}>
          <option value="">No prompt</option>
          {[...new Set([...prompts, ...(draft.prompt ? [draft.prompt] : [])])].map((p) => <option key={p}>{p}</option>)}
        </Select>
      </Field>
      <Field label="Or write your own question"><Input value={prompts.includes(draft.prompt) ? "" : draft.prompt} maxLength={300} onChange={(e) => set({ prompt: e.target.value })} /></Field>
      {draft.prompt && <p className="font-display text-2xl italic">{draft.prompt}</p>}
      <Input aria-label="Reflection title" placeholder="Title, optional" value={draft.title} onChange={(e) => set({ title: e.target.value })} />
      <Editor label="Reflection" value={draft.body_html} onChange={(body_html) => set({ body_html })} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" required value={draft.entry_date} onChange={(e) => set({ entry_date: e.target.value })} /></Field>
        <Field label="Mood"><Select value={draft.mood} onChange={(e) => set({ mood: e.target.value })}><option value="">None</option>{MOODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
      </div>
      <details open={Boolean(draft.quotes || draft.private_notes)}>
        <summary className="text-sm text-muted">Favorite quotes and private notes</summary>
        <div className="mt-3 grid gap-3">
          <Field label="Quotes, with a blank line between each"><Textarea rows={3} value={draft.quotes} onChange={(e) => set({ quotes: e.target.value })} /></Field>
          <Field label="Private notes, never shown publicly"><Textarea rows={3} value={draft.private_notes} onChange={(e) => set({ private_notes: e.target.value })} /></Field>
        </div>
      </details>
      <Check label="Contains spoilers" checked={draft.spoiler} onChange={(e) => set({ spoiler: e.target.checked })} />
      <p className="text-xs text-muted">Tags apply to the whole experience. Edit them under “Edit details”.</p>
      {error && <p role="alert" className="text-sm text-mark">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" className="mr-auto" onClick={async () => { await drafts.drop(key); onClose(); }}>Discard draft</Button>
        {error.includes("another device") && <Button onClick={saveCopy}>Save mine as a second reflection</Button>}
        <Button onClick={onClose}>Close, keep draft</Button>
        <Button type="submit" variant="primary">Save reflection</Button>
      </div>
    </form>
  );
}
