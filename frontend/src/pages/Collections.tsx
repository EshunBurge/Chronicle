import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Cover } from "../components/media";
import { Button, Check, Dialog, Empty, Field, Input, PageHeader, Query, Textarea } from "../components/ui";
import { upload, write } from "../lib/api";
import { typeLabel } from "../lib/format";
import { useApi, useCollections } from "../lib/hooks";
import { useUI } from "../lib/store";
import type { Collection } from "../lib/types";

export default function Collections() {
  const query = useCollections();
  const [params, setParams] = useSearchParams();
  const creating = params.has("new");
  return (
    <>
      <PageHeader title="Collections" intro="Shelves of your own making. One title can sit on many of them."
        actions={<Button variant="primary" onClick={() => setParams({ new: "1" })}>New collection</Button>} />
      <Query query={query}>{(list) => list.length ? (
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{list.map((c) => (
          <Link key={c.id} to={`/collections/${c.id}`} className="block">
            <div className="flex h-40 items-end gap-1 overflow-hidden border-b-4 border-accent bg-sheet px-3">
              {c.cover ? <img src={c.cover} alt="" loading="lazy" className="h-full w-full object-cover" /> : c.items.slice(0, 4).map((m) => <Cover key={m.id} media={m} className="w-1/4" />)}
            </div>
            <h3 className="mt-2">{c.title}</h3><p className="text-sm text-muted">{c.items.length} {c.items.length === 1 ? "title" : "titles"}{c.is_public ? ", public" : ""}</p>
          </Link>
        ))}</div>
      ) : <Empty title="No collections yet">Try “Comfort films” or “Albums for rainy days”.</Empty>}</Query>
      {creating && <CollectionForm onClose={() => setParams({})} />}
    </>
  );
}

function CollectionForm({ record, onClose }: { record?: Collection; onClose(): void }) {
  const say = useUI((s) => s.say);
  const [title, setTitle] = useState(record?.title ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [isPublic, setPublic] = useState(record?.is_public ?? false);
  const [cover, setCover] = useState(record?.cover_image_id ?? null);
  return (
    <Dialog title={record ? "Edit collection" : "New collection"} onClose={onClose}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        const body = { title, description, is_public: isPublic, cover_image_id: cover };
        try {
          await write(record ? "PATCH" : "POST", record ? `/collections/${record.id}` : "/collections", record ? body : { ...body, id: crypto.randomUUID() }, `Collection “${title}”`);
          onClose();
        } catch (err) { say((err as Error).message); }
      }}>
        <Field label="Title"><Input required autoFocus maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Description"><Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label="Cover image, optional"><input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f).then((i) => setCover(i.id)).catch(() => say("That image could not be uploaded.")); }} /></Field>
        {cover && <Button variant="link" onClick={() => setCover(null)}>Remove cover image</Button>}
        <Check label="Show on my public profile" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
        <Button type="submit" variant="primary">{record ? "Save changes" : "Create collection"}</Button>
      </form>
    </Dialog>
  );
}

export function CollectionPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const say = useUI((s) => s.say);
  const [editing, setEditing] = useState(false);
  const query = useApi<Collection>(["collections", id], `/collections/${id}`);
  return (
    <Query query={query}>{(c) => {
      const act = (method: "PATCH" | "DELETE", path: string, body?: Record<string, unknown>) => write(method, path, body, `Change “${c.title}”`).catch((e) => say(e.message));
      const move = (from: number, by: number) => {
        const ids = c.items.map((m) => m.id);
        ids.splice(from + by, 0, ...ids.splice(from, 1));
        void act("PATCH", `/collections/${c.id}`, { media_ids: ids });
      };
      return <>
        <PageHeader title={c.title} intro={c.description} actions={<>
          <Button onClick={() => setEditing(true)}>Edit</Button>
          <Button variant="danger" onClick={async () => { if (confirm("Delete this collection? The titles stay in your library.")) { await act("DELETE", `/collections/${c.id}`); navigate("/collections"); } }}>Delete</Button>
        </>} />
        {c.cover && <img src={c.cover} alt="" className="mb-6 max-h-64 w-full object-cover" />}
        {c.items.length ? <ol>{c.items.map((m, i) => (
          <li key={m.id} className="flex items-center gap-4 border-b border-rule py-3">
            <span className="w-6 text-right font-display text-xl text-muted">{i + 1}</span>
            <Cover media={m} className="w-12" />
            <Link to={`/media/${m.id}`} className="min-w-0 flex-1"><p className="truncate font-display text-xl">{m.title}</p><p className="truncate text-sm text-muted">{m.creator || typeLabel(m)}</p></Link>
            <Button variant="ghost" size="sm" aria-label={`Move ${m.title} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></Button>
            <Button variant="ghost" size="sm" aria-label={`Move ${m.title} down`} disabled={i === c.items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></Button>
            <Button variant="ghost" size="sm" aria-label={`Remove ${m.title}`} onClick={() => act("DELETE", `/collections/${c.id}/items/${m.id}`)}><X size={16} /></Button>
          </li>
        ))}</ol> : <Empty title="This shelf is empty">Open any title in your Chronicle and tick this collection.</Empty>}
        {editing && <CollectionForm record={c} onClose={() => setEditing(false)} />}
      </>;
    }}</Query>
  );
}
