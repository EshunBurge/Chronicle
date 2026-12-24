import { useState } from "react";
import { Cover } from "../components/media";
import { Button, Empty, Input, PageHeader, Query, Section, Select } from "../components/ui";
import { write } from "../lib/api";
import { TYPE_LABEL } from "../lib/format";
import { useApi } from "../lib/hooks";
import { useUI } from "../lib/store";
import type { Found, MediaType } from "../lib/types";

interface Shelf { type: MediaType; title: string; source: string; items: Found[]; message?: string }

export default function Discover() {
  const [type, setType] = useState("");
  const [genre, setGenre] = useState("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState("popular");
  const params = new URLSearchParams(Object.entries({ type, genre: genre.trim(), year }).filter(([, v]) => v)).toString();
  const picks = useApi<Shelf[]>(["discover", "recommended", params], `/discover/recommended?${params}`);
  const trending = useApi<Shelf[]>(["discover", "trending", type], `/discover/trending${type ? `?type=${type}` : ""}`);

  // Genre and year narrow the trending shelves too; "popularity" keeps the source's order.
  const narrow = (items: Found[]) => {
    const out = items.filter((i) => (!year || String(i.year) === year) && (!genre.trim() || i.genres.some((g) => g.includes(genre.trim().toLowerCase()))));
    return sort === "newest" ? [...out].sort((a, b) => (b.year ?? 0) - (a.year ?? 0)) : out;
  };

  return (
    <>
      <PageHeader title="Discover" intro="Popular now, and suggestions drawn from what you have rated and favorited." />
      <div className="mb-8 flex flex-wrap gap-2">
        <Select aria-label="Category" className="w-auto" value={type} onChange={(e) => setType(e.target.value)}><option value="">All categories</option>{(["movie", "book", "tv", "album", "podcast", "game"] as const).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</Select>
        <Input aria-label="Genre" placeholder="Genre" className="w-40" value={genre} onChange={(e) => setGenre(e.target.value)} />
        <Input aria-label="Release year" placeholder="Year" type="number" className="w-28" value={year} onChange={(e) => setYear(e.target.value)} />
        <Select aria-label="Order" className="w-auto" value={sort} onChange={(e) => setSort(e.target.value)}><option value="popular">Most popular</option><option value="newest">Newest</option></Select>
      </div>
      <Query query={picks}>{(shelves) => shelves.length ? <>{shelves.map((s) => <Row key={s.title + s.type} shelf={{ ...s, title: `${s.title} (${TYPE_LABEL[s.type].toLowerCase()})` }} items={narrow(s.items)} />)}</>
        : <div className="mb-10"><Empty title="No suggestions yet">Rate or favorite a few things, or type a genre above. Suggestions cover books, films, TV and games.</Empty></div>}</Query>
      <Query query={trending}>{(shelves) => <>{shelves.map((s) => <Row key={s.type} shelf={s} items={narrow(s.items)} />)}</>}</Query>
    </>
  );
}

function Row({ shelf, items }: { shelf: Shelf; items: Found[] }) {
  return (
    <Section title={shelf.title}>
      {shelf.message ? <p className="text-sm text-muted">{shelf.message}</p> : items.length === 0 ? <p className="text-sm text-muted">Nothing here matches those filters.</p> : (
        <div className="flex snap-x gap-4 overflow-x-auto pb-3">{items.map((i) => <Card key={`${i.provider}-${i.external_id}`} item={i} />)}</div>
      )}
      <p className="mt-1 text-xs text-muted">Source: {shelf.source}</p>
    </Section>
  );
}

function Card({ item }: { item: Found }) {
  const say = useUI((s) => s.say);
  const [added, setAdded] = useState(false);
  return (
    <div className="w-32 shrink-0 snap-start">
      <Cover media={{ ...item, cover: item.cover_url }} className="w-full" />
      <p className="mt-2 line-clamp-2 text-sm font-medium">{item.title}</p>
      <p className="truncate text-xs text-muted">{[item.creator, item.year].filter(Boolean).join(", ")}</p>
      <Button size="sm" className="mt-2 w-full text-xs" disabled={added} onClick={async () => {
        try {
          await write("POST", "/experiences", { id: crypto.randomUUID(), status: "want", media: { ...item, id: crypto.randomUUID() } }, `Want “${item.title}”`);
          setAdded(true); say("Added to your want list");
        } catch (e) { say((e as Error).message); }
      }}>{added ? "Added" : "Want to experience"}</Button>
    </div>
  );
}
