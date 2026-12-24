import { Link } from "react-router-dom";
import { Cover, EntryRow } from "../components/media";
import { Button, Empty, Query, Section } from "../components/ui";
import { fmtDate, greeting, isoDay, typeLabel } from "../lib/format";
import { useApi, useProfile } from "../lib/hooks";
import { useUI } from "../lib/store";
import type { Experience, Page, Stats } from "../lib/types";

export default function Home() {
  const { openLog } = useUI();
  const profile = useProfile().data;
  const year = new Date().getFullYear();
  const current = useApi<Page<Experience>>(["experiences", "current"], "/experiences?status=current&page_size=12");
  const recent = useApi<Page<Experience>>(["experiences", "recent"], "/experiences?page_size=6");
  const done = useApi<Page<Experience>>(["experiences", "past"], "/experiences?status=completed&sort=completed&page_size=100");
  const stats = useApi<Stats>(["statistics", year], `/statistics/yearly?year=${year}`);
  const name = profile?.display_name.split(" ")[0];

  return (
    <>
      <header className="mb-10 border-b border-rule pb-8">
        <p className="text-sm text-muted">{fmtDate(isoDay(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        <h1 className="mt-2">{greeting()}{name ? `, ${name}` : ""}.</h1>
        <p className="mt-2 font-display text-2xl text-muted">What have you been experiencing lately?</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => openLog()}>Log something</Button>
          {([["book", "Log a book"], ["movie", "Log a film"], ["tv", "Log a TV show"], ["album", "Log an album"]] as const).map(([t, label]) =>
            <Button key={t} onClick={() => openLog({ type: t })}>{label}</Button>)}
          <Link className="inline-flex h-10 items-center rounded-md border border-rule bg-sheet px-4 text-sm font-medium" to="/journal/new">Write a reflection</Link>
          <Link className="inline-flex h-10 items-center rounded-md border border-rule bg-sheet px-4 text-sm font-medium" to="/collections?new=1">Create a collection</Link>
        </div>
      </header>

      <Section title="Currently experiencing">
        <Query query={current}>{(page) => page.items.length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {page.items.map((e) => {
              const pct = e.progress && e.progress_total ? Math.min(100, Math.round((e.progress / e.progress_total) * 100)) : null;
              return (
                <Link key={e.id} to={`/media/${e.media.id}`} className="flex gap-4 border border-rule bg-sheet p-4">
                  <Cover media={e.media} className="w-20 self-start" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted">{typeLabel(e.media)}</p>
                    <h3>{e.media.title}</h3>
                    {e.started_on && <p className="text-sm text-muted">Started {fmtDate(e.started_on)}</p>}
                    {pct !== null && <><progress className="mt-2 h-1.5 w-full accent-(--accent)" value={pct} max={100} aria-label="Progress" /><p className="text-xs text-muted">{e.progress} of {e.progress_total}</p></>}
                  </div>
                </Link>
              );
            })}
          </div>
        ) : <Empty title="Nothing on the go">Log something with the status “Currently experiencing” and it stays here until you finish.</Empty>}</Query>
      </Section>

      <Section title="Recently logged" action={<Link to="/chronicle" className="text-sm text-accent underline">See everything</Link>}>
        <Query query={recent}>{(page) => page.items.length ? <div className="border-t border-rule">{page.items.map((e) => <EntryRow key={e.id} entry={e} />)}</div>
          : <Empty title="Your Chronicle starts here"><p>Log a book, film or album. A title and a date are enough.</p></Empty>}</Query>
      </Section>

      <Section title={`Your ${year} in media`} action={<Link to="/statistics" className="text-sm text-accent underline">Full statistics</Link>}>
        <Query query={stats}>{(s) => (
          <dl className="grid grid-cols-2 border-l border-t border-rule sm:grid-cols-3">
            {([["Books read", s.totals.completed.book], ["Films watched", s.totals.completed.movie], ["TV shows completed", s.totals.completed.tv],
              ["Albums listened to", s.totals.completed.album], ["Games played", s.totals.completed.game], ["Entries logged", s.totals.entries]] as const).map(([label, n]) => (
              <div key={label} className="border-b border-r border-rule p-4"><dd className="font-display text-4xl">{n ?? 0}</dd><dt className="text-sm text-muted">{label}</dt></div>
            ))}
          </dl>
        )}</Query>
      </Section>

      {done.data && <Memory entries={done.data.items} />}
    </>
  );
}

/** Prefers an anniversary; otherwise something finished at least a month ago. Stable for the day. */
export function pickMemory(entries: Experience[], today = isoDay()) {
  const past = entries.filter((e) => e.finished_on && e.finished_on < today);
  const anniversary = past.find((e) => e.finished_on!.slice(5) === today.slice(5));
  if (anniversary) {
    const years = Number(today.slice(0, 4)) - Number(anniversary.finished_on!.slice(0, 4));
    return { entry: anniversary, when: years === 1 ? "One year ago" : `${years} years ago` };
  }
  const older = past.filter((e) => (Date.parse(today) - Date.parse(e.finished_on!)) / 86_400_000 > 30);
  if (!older.length) return null;
  const entry = older[Math.floor(Date.parse(today) / 86_400_000) % older.length];
  return { entry, when: `Back on ${fmtDate(entry.finished_on, { month: "long", day: "numeric", year: "numeric" })}` };
}

function Memory({ entries }: { entries: Experience[] }) {
  const memory = pickMemory(entries);
  if (!memory) return null;
  const { entry, when } = memory;
  const words = entry.reflections.find((r) => !r.spoiler)?.body_text;
  return (
    <Section title="A memory">
      <Link to={`/media/${entry.media.id}`} className="flex gap-5">
        <Cover media={entry.media} className="w-24 self-start" />
        <div><p className="font-display text-2xl">{when}, you finished <em>{entry.media.title}</em>.</p>
          {words && <blockquote className="prose-journal mt-3 line-clamp-4 italic text-muted">{words}</blockquote>}</div>
      </Link>
    </Section>
  );
}
