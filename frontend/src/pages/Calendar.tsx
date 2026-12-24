import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Cover } from "../components/media";
import { Button, Chip, cn, Empty, PageHeader, Query } from "../components/ui";
import { asDate, fmtDate, isoDay } from "../lib/format";
import { useApi } from "../lib/hooks";
import type { CalendarEvent } from "../lib/types";

const KIND = { started: "Started", finished: "Finished", episode: "Watched", reflection: "Reflected", journal: "Journal" };
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);

export function range(mode: "month" | "week" | "timeline", cursor: Date): [Date, Date] {
  if (mode === "week") { const start = addDays(cursor, -cursor.getDay()); return [start, addDays(start, 6)]; }
  if (mode === "timeline") return [new Date(cursor.getFullYear(), 0, 1, 12), new Date(cursor.getFullYear(), 11, 31, 12)];
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1, 12);
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0, 12);
  return [addDays(first, -first.getDay()), addDays(last, 6 - last.getDay())];
}

export function MediaCalendar() {
  const [mode, setMode] = useState<"month" | "week" | "timeline">("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [picked, setPicked] = useState(isoDay());
  const [start, end] = range(mode, cursor);
  const query = useApi<CalendarEvent[]>(["calendar", isoDay(start), isoDay(end)], `/calendar?start=${isoDay(start)}&end=${isoDay(end)}`);
  const step = (n: number) => setCursor(mode === "week" ? addDays(cursor, 7 * n) : mode === "month" ? new Date(cursor.getFullYear(), cursor.getMonth() + n, 1, 12) : new Date(cursor.getFullYear() + n, 0, 1, 12));
  const title = mode === "timeline" ? String(cursor.getFullYear()) : mode === "month" ? cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : `Week of ${fmtDate(isoDay(start))}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button size="icon" aria-label="Earlier" onClick={() => step(-1)}><ChevronLeft size={18} /></Button>
        <Button size="icon" aria-label="Later" onClick={() => step(1)}><ChevronRight size={18} /></Button>
        <h2 className="mr-auto" aria-live="polite">{title}</h2>
        {(["month", "week", "timeline"] as const).map((m) => <Chip key={m} active={m === mode} onClick={() => setMode(m)}>{m === "timeline" ? "Year timeline" : m[0].toUpperCase() + m.slice(1)}</Chip>)}
      </div>
      <Query query={query}>{(events) => {
        // Journal entries are placed by the viewer's own time zone.
        const day = (e: CalendarEvent) => (e.at ? isoDay(new Date(e.at)) : e.date);
        const on = (d: string) => events.filter((e) => day(e) === d);
        if (mode === "timeline") {
          const days = [...new Set(events.map(day))].sort().reverse();
          return days.length ? <>{days.map((d) => <Day key={d} date={d} events={on(d)} />)}</> : <Empty title="A quiet year" />;
        }
        const cells = [];
        for (let d = start; isoDay(d) <= isoDay(end); d = addDays(d, 1)) cells.push(d);
        return <>
          <div className="grid grid-cols-7 border-l border-t border-rule">
            {cells.slice(0, 7).map((d) => <div key={d.getDay()} className="border-b border-r border-rule py-1 text-center text-xs text-muted">{d.toLocaleDateString(undefined, { weekday: "short" })}</div>)}
            {cells.map((d) => {
              const iso = isoDay(d), list = on(iso);
              return (
                <button key={iso} type="button" onClick={() => setPicked(iso)} aria-pressed={picked === iso}
                  aria-label={`${fmtDate(iso)}, ${list.length} experiences`}
                  className={cn("flex min-w-0 flex-col items-start gap-1 overflow-hidden border-b border-r border-rule p-1 text-left", mode === "week" ? "h-48" : "h-16 sm:h-24",
                    picked === iso && "bg-sheet ring-2 ring-inset ring-accent", mode === "month" && d.getMonth() !== cursor.getMonth() && "text-muted")}>
                  <span className={cn("text-xs", iso === isoDay() && "rounded-full bg-accent px-1.5 text-on-accent")}>{d.getDate()}</span>
                  {list.slice(0, mode === "week" ? 6 : 2).map((e, i) => <span key={i} className="hidden w-full truncate text-xs sm:block">{e.media?.title ?? "Journal"}</span>)}
                  {list.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-accent sm:hidden" />}
                </button>
              );
            })}
          </div>
          <div className="mt-6">{on(picked).length ? <Day date={picked} events={on(picked)} /> : <p className="text-sm text-muted">Nothing recorded on {fmtDate(picked)}.</p>}</div>
        </>;
      }}</Query>
    </>
  );
}

function Day({ date, events }: { date: string; events: CalendarEvent[] }) {
  return (
    <section className="mb-6"><h3>{asDate(date).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h3>
      <ul>{events.map((e, i) => (
        <li key={i}><Link to={e.link} className="flex items-center gap-3 border-b border-rule py-2">
          {e.media && <Cover media={e.media} className="w-9" />}
          <span className="min-w-0"><span className="block text-xs text-muted">{KIND[e.kind]}</span><span className="block truncate">{e.media?.title ?? e.detail}</span>
            {e.media && e.detail && <span className="block truncate text-sm text-muted">{e.detail}</span>}</span>
        </Link></li>
      ))}</ul>
    </section>
  );
}

export default function CalendarPage() {
  return <><PageHeader title="Calendar" intro="Choose a day to see what you experienced." /><MediaCalendar /></>;
}
