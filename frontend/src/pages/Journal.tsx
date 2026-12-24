import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Button, Empty, Input, PageHeader, Query, Select } from "../components/ui";
import { get } from "../lib/api";
import { fmtDate, MOODS } from "../lib/format";
import type { Journal, Page } from "../lib/types";

export default function JournalList() {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [mood, setMood] = useState("");
  const params = new URLSearchParams(Object.entries({ q, tag, mood }).filter(([, v]) => v)).toString();
  const query = useInfiniteQuery({
    queryKey: ["journal", params], initialPageParam: 1,
    queryFn: ({ pageParam }) => get<Page<Journal>>(`/journal?${params}&page=${pageParam}`),
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
  });
  return (
    <>
      <PageHeader title="Journal" intro="A private notebook for anything: habits, favorites, memories, ideas."
        actions={<Link to="/journal/new" className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent">New entry</Link>} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Input type="search" aria-label="Search the journal" placeholder="Search your writing" className="min-w-48 flex-1" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input aria-label="Filter by tag" placeholder="Tag" className="w-32" value={tag} onChange={(e) => setTag(e.target.value)} />
        <Select aria-label="Filter by mood" className="w-auto" value={mood} onChange={(e) => setMood(e.target.value)}><option value="">Any mood</option>{MOODS.map((m) => <option key={m}>{m}</option>)}</Select>
      </div>
      <Query query={query}>{(data) => {
        const items = data.pages.flatMap((p) => p.items);
        if (!items.length) return <Empty title={params ? "No entries match" : "A blank notebook"}>{params ? "Try a different word." : "Write about anything. You can link entries to things you have logged."}</Empty>;
        return <>
          {items.map((j) => (
            <Link key={j.id} to={`/journal/${j.id}`} className="grid gap-1 border-b border-rule py-5 sm:grid-cols-[9rem_1fr] sm:gap-6">
              <time className="text-sm text-muted">{fmtDate(j.entry_at)}</time>
              <div className="min-w-0"><h2 className="text-xl">{j.title || "Untitled"}</h2><p className="prose-journal line-clamp-3 text-base! text-muted">{j.body_text}</p>
                <p className="mt-1 flex flex-wrap gap-2 text-xs text-muted">{j.mood && <span>{j.mood}</span>}{j.tags.map((t) => <span key={t}>#{t}</span>)}{j.media.map((m) => <em key={m.id}>{m.title}</em>)}</p></div>
            </Link>
          ))}
          {query.hasNextPage && <Button className="mt-6" onClick={() => query.fetchNextPage()}>Load more</Button>}
        </>;
      }}</Query>
    </>
  );
}
