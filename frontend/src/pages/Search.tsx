import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Cover, EntryRow } from "../components/media";
import { Button, Chip, Empty, Input, PageHeader, Query, Section } from "../components/ui";
import { fmtDate, typeLabel } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { Collection, Experience, Journal, Media, Reflection } from "../lib/types";

interface Results { media: Media[]; reflections: Reflection[]; experiences: Experience[]; journal: Journal[]; collections: Collection[]; tags: string[] }
const AREAS = ["all", "media", "writing", "journal", "collections"] as const;
const recent = {
  get(): string[] { try { return JSON.parse(localStorage.getItem("chronicle-searches") ?? "[]"); } catch { return []; } },
  set(list: string[]) { try { localStorage.setItem("chronicle-searches", JSON.stringify(list)); } catch { /* optional */ } },
};

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get("q") ?? "");
  const [area, setArea] = useState<(typeof AREAS)[number]>("all");
  const [history, setHistory] = useState(recent.get);
  const q = params.get("q") ?? "";
  useEffect(() => { const t = setTimeout(() => setParams(text.trim() ? { q: text.trim() } : {}, { replace: true }), 250); return () => clearTimeout(t); }, [text]);
  const query = useApi<Results>(["search", q], `/search?q=${encodeURIComponent(q)}`, q.length > 0);
  const suggestions = useApi<{ genres: string[]; tags: string[] }>(["experiences", "facets"], "/experiences/facets").data;
  const remember = () => { if (!q) return; const next = [q, ...history.filter((h) => h !== q)].slice(0, 8); recent.set(next); setHistory(next); };
  const show = (a: (typeof AREAS)[number]) => area === "all" || area === a;

  return (
    <>
      <PageHeader title="Search" intro="Your library, reflections, journal, collections and tags." />
      <form onSubmit={(e) => { e.preventDefault(); remember(); }}><Input type="search" autoFocus aria-label="Search everything" placeholder="A title, a phrase you wrote, a tag" value={text} onChange={(e) => setText(e.target.value)} onBlur={remember} /></form>
      <div className="my-4 flex flex-wrap gap-2">{AREAS.map((a) => <Chip key={a} active={a === area} onClick={() => setArea(a)}>{a[0].toUpperCase() + a.slice(1)}</Chip>)}</div>
      {!q ? <>
        {history.length > 0 && <Section title="Recent searches" action={<Button variant="link" onClick={() => { recent.set([]); setHistory([]); }}>Clear</Button>}>
          <div className="flex flex-wrap gap-2">{history.map((h) => <Chip key={h} onClick={() => setText(h)}>{h}</Chip>)}</div></Section>}
        {suggestions && [...suggestions.tags, ...suggestions.genres].length > 0 && <Section title="Try"><div className="flex flex-wrap gap-2">{[...new Set([...suggestions.tags, ...suggestions.genres])].slice(0, 16).map((s) => <Chip key={s} onClick={() => setText(s)}>{s}</Chip>)}</div></Section>}
      </> : <Query query={query}>{(r) => {
        const count = (show("media") ? r.media.length : 0) + (show("writing") ? r.reflections.length + r.experiences.length : 0) + (show("journal") ? r.journal.length : 0) + (show("collections") ? r.collections.length : 0) + (area === "all" ? r.tags.length : 0);
        if (!count) return <Empty title={`Nothing found for “${q}”`}>Check the spelling, or try a single word.</Empty>;
        return <>
          {area === "all" && r.tags.length > 0 && <Section title="Tags"><div className="flex flex-wrap gap-2">{r.tags.map((t) => <Link key={t} to={`/chronicle?tag=${encodeURIComponent(t)}&view=list`} className="rounded-full border border-rule px-3 py-1 text-sm">{t}</Link>)}</div></Section>}
          {show("media") && r.media.length > 0 && <Section title="Library">{r.media.map((m) => <Link key={m.id} to={`/media/${m.id}`} className="flex items-center gap-3 border-b border-rule py-2"><Cover media={m} className="w-10" /><span><span className="block">{m.title}</span><span className="text-sm text-muted">{m.creator || typeLabel(m)}</span></span></Link>)}</Section>}
          {show("writing") && r.reflections.length > 0 && <Section title="Reflections">{r.reflections.map((x) => <Link key={x.id} to={`/media/${x.media!.id}`} className="block border-b border-rule py-3"><p className="text-sm text-muted">{x.media!.title}, {fmtDate(x.entry_date)}</p><p className="line-clamp-2 font-reading italic">{x.spoiler ? "Contains spoilers" : x.body_text}</p></Link>)}</Section>}
          {show("writing") && r.experiences.length > 0 && <Section title="Reviews and notes">{r.experiences.map((e) => <EntryRow key={e.id} entry={e} />)}</Section>}
          {show("journal") && r.journal.length > 0 && <Section title="Journal">{r.journal.map((j) => <Link key={j.id} to={`/journal/${j.id}`} className="block border-b border-rule py-3"><h3>{j.title || "Untitled"}</h3><p className="line-clamp-2 text-sm text-muted">{j.body_text}</p></Link>)}</Section>}
          {show("collections") && r.collections.length > 0 && <Section title="Collections">{r.collections.map((c) => <Link key={c.id} to={`/collections/${c.id}`} className="block border-b border-rule py-3">{c.title}</Link>)}</Section>}
        </>;
      }}</Query>}
    </>
  );
}
