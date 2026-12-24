import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EntryRow, Shelf, Tile } from "../components/media";
import { MediaCalendar } from "./Calendar";
import { Button, Chip, Empty, Field, Input, PageHeader, Query, Select } from "../components/ui";
import { get, session } from "../lib/api";
import { listOps } from "../lib/offline";
import { useUI } from "../lib/store";
import { fmtDate, ratingText, statusLabel, TYPE_LABEL } from "../lib/format";
import { useApi, useCollections, useProfile } from "../lib/hooks";
import { MEDIA_TYPES, STATUSES, type Experience, type Page } from "../lib/types";

const SORTS = [["added", "Recently added"], ["completed", "Recently completed"], ["oldest", "Oldest first"], ["highest", "Highest rated"], ["lowest", "Lowest rated"], ["title", "Alphabetical"]];
const VIEWS = ["grid", "list", "timeline", "calendar"] as const;

export default function Chronicle() {
  const [params, setParams] = useSearchParams();
  const profile = useProfile().data;
  const collections = useCollections().data ?? [];
  const facets = useApi<{ genres: string[]; tags: string[] }>(["experiences", "facets"], "/experiences/facets").data;
  const [view, setView] = useState<(typeof VIEWS)[number]>((params.get("view") as "grid") || "grid");
  const value = (k: string) => params.get(k) ?? "";
  const set = (k: string, v: string) => { v ? params.set(k, v) : params.delete(k); setParams(params, { replace: true }); };

  const filters = new URLSearchParams(params);
  filters.delete("view");
  const query = filters.toString();
  const results = useInfiniteQuery({
    queryKey: ["experiences", "archive", query], initialPageParam: 1,
    queryFn: ({ pageParam }) => get<Page<Experience>>(`/experiences?${query}&page=${pageParam}`),
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
  });
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const observer = new IntersectionObserver(([e]) => { if (e.isIntersecting && !results.isFetching) void results.fetchNextPage(); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [results.hasNextPage, results.isFetching, view]);

  const select = (key: string, label: string, options: [string, string][]) => (
    <Field label={label}><Select value={value(key)} onChange={(e) => set(key, e.target.value)}><option value="">Any</option>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Field>
  );

  return (
    <>
      <PageHeader title="My Chronicle" intro="Everything you have logged, each time you experienced it." />
      <Waiting />
      <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="View">
        {VIEWS.map((v) => <Chip key={v} active={view === v} onClick={() => { setView(v); set("view", v); }}>{v[0].toUpperCase() + v.slice(1)}</Chip>)}
      </div>
      {view === "calendar" ? <MediaCalendar /> : <>
        <div className="mb-3 flex flex-wrap gap-2">
          <Input type="search" aria-label="Filter by title or creator" placeholder="Title or creator" className="min-w-48 flex-1" value={value("q")} onChange={(e) => set("q", e.target.value)} />
          <Select aria-label="Sort" className="w-auto" value={value("sort") || "added"} onChange={(e) => set("sort", e.target.value)}>{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
        </div>
        <details className="mb-6 border-b border-rule pb-4">
          <summary className="text-sm text-muted">Filters</summary>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            {select("type", "Media type", MEDIA_TYPES.map((t) => [t, TYPE_LABEL[t]]))}
            {select("status", "Status", STATUSES.map((s) => [s, statusLabel(s, profile)]))}
            {profile?.rating_scale !== "none" && select("min_rating", "Rated at least", [4, 6, 8, 10].map((n) => [String(n), ratingText(n, profile?.rating_scale)]))}
            {select("genre", "Genre", (facets?.genres ?? []).map((g) => [g, g]))}
            {select("tag", "Tag", (facets?.tags ?? []).map((g) => [g, g]))}
            {select("collection_id", "Collection", collections.map((c) => [c.id, c.title]))}
            <Field label="From"><Input type="date" value={value("date_from")} onChange={(e) => set("date_from", e.target.value)} /></Field>
            <Field label="To"><Input type="date" value={value("date_to")} onChange={(e) => set("date_to", e.target.value)} /></Field>
            {select("favorite", "Favorites", [["true", "Favorites only"]])}
            {select("repeated", "Returned to", [["true", "More than once"]])}
          </div>
          {query && <Button variant="link" className="mt-3" onClick={() => setParams(view === "grid" ? {} : { view })}>Clear all filters</Button>}
        </details>
        <Query query={results}>{(data) => {
          const items = data.pages.flatMap((p) => p.items);
          if (!items.length) return <Empty title="Nothing matches">Change or clear the filters, or log something new.</Empty>;
          return <>
            <p className="mb-4 text-sm text-muted" role="status">{data.pages[0].total} {data.pages[0].total === 1 ? "entry" : "entries"}</p>
            {view === "grid" && <Shelf>{items.map((e) => <Tile key={e.id} media={e.media} note={ratingText(e.rating, profile?.rating_scale) || statusLabel(e.status, profile)} />)}</Shelf>}
            {view === "list" && <div className="border-t border-rule"><h2 className="sr-only">Entries</h2>{items.map((e) => <EntryRow key={e.id} entry={e} />)}</div>}
            {view === "timeline" && <Timeline items={items} />}
            {results.hasNextPage && <div ref={sentinel} className="py-6 text-center"><Button onClick={() => results.fetchNextPage()}>Load more</Button></div>}
          </>;
        }}</Query>
      </>}
    </>
  );
}

/** Things logged offline, shown until the server has them. */
function Waiting() {
  const pending = useUI((s) => s.pending);
  const [labels, setLabels] = useState<string[]>([]);
  useEffect(() => { void listOps(session.userId).then((ops) => setLabels(ops.filter((o) => o.method === "POST").map((o) => o.label))); }, [pending]);
  if (!labels.length) return null;
  return (
    <section aria-label="Waiting to sync" className="mb-6 border border-dashed border-rule p-3 text-sm">
      <p className="font-medium">Saved on this device, not yet synced</p>
      <ul className="mt-1 list-disc pl-5">{labels.map((l, i) => <li key={i}>{l}</li>)}</ul>
      <Link to="/settings#sync" className="underline">Sync details</Link>
    </section>
  );
}

function Timeline({ items }: { items: Experience[] }) {
  const day = (e: Experience) => e.finished_on ?? e.started_on ?? e.created_at.slice(0, 10);
  const months = new Map<string, Experience[]>();
  [...items].sort((a, b) => day(b).localeCompare(day(a))).forEach((e) => {
    const key = fmtDate(day(e), { month: "long", year: "numeric" });
    months.set(key, [...(months.get(key) ?? []), e]);
  });
  return <>{[...months].map(([month, entries]) => (
    <section key={month} className="mb-8"><h2 className="mb-2 text-xl">{month}</h2>
      <ol className="border-l border-accent pl-5">{entries.map((e) => <li key={e.id} className="relative before:absolute before:-left-[1.56rem] before:top-7 before:h-2.5 before:w-2.5 before:rounded-full before:bg-accent"><EntryRow entry={e} /></li>)}</ol>
    </section>
  ))}</>;
}
