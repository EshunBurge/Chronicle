import { useState } from "react";
import { Shelf, Tile } from "../components/media";
import { Empty, PageHeader, Query, Section, Select } from "../components/ui";
import { ratingText, TYPE_LABEL } from "../lib/format";
import { useApi, useProfile } from "../lib/hooks";
import type { Stats } from "../lib/types";

/** Accessible bar chart: the numbers are real text, the bars are decoration. */
function Bars({ rows, unit = "", max }: { rows: { label: string; value: number; shown?: string }[]; unit?: string; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-muted">Not enough logged yet.</p>;
  return (
    <ul className="grid gap-2">{rows.map((r) => (
      <li key={r.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-3 text-sm">
        <span className="truncate">{r.label}</span>
        <span aria-hidden className="h-3"><span className="block h-full rounded-r-sm bg-accent" style={{ width: `${(r.value / top) * 100}%` }} /></span>
        <span className="text-right tabular-nums">{r.shown ?? `${r.value}${unit}`}</span>
      </li>
    ))}</ul>
  );
}
const month = (key: string) => new Date(`${key}-01T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "2-digit" });

export default function Statistics() {
  const [year, setYear] = useState("");
  const scale = useProfile().data?.rating_scale;
  const query = useApi<Stats>(["statistics", year || "all"], year ? `/statistics/yearly?year=${year}` : "/statistics/overview");
  const years = useApi<Stats>(["statistics", "all"], "/statistics/overview").data?.years ?? [];
  return (
    <>
      <PageHeader title={year ? `Your ${year}` : "Statistics"} intro={year ? "Your year in media." : "Drawn only from what you have logged."}
        actions={<Select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)}><option value="">All time</option>{years.map((y) => <option key={y}>{y}</option>)}</Select>} />
      <Query query={query}>{(s) => !s.totals.entries && !s.totals.reflections ? <Empty title="Nothing to count yet">Log a few experiences and they will add up here.</Empty> : <>
        {s.insights.length > 0 && <div className="mb-10 grid gap-3">{s.insights.map((line) => <p key={line} className="border-l-2 border-mark pl-4 font-display text-2xl">{line}</p>)}</div>}
        <dl className="mb-12 grid grid-cols-2 border-l border-t border-rule sm:grid-cols-4">
          {([["Entries", s.totals.entries], ["Books read", s.totals.completed.book], ["Films watched", s.totals.completed.movie], ["Shows completed", s.totals.completed.tv],
            ["Albums", s.totals.completed.album], ["Games", s.totals.completed.game], ["Reflections", s.totals.reflections], ["Favorites", s.totals.favorites],
            ["Pages in finished books", s.totals.pages_read], ["Abandoned", s.totals.abandoned]] as const).map(([label, n]) => (
            <div key={label} className="border-b border-r border-rule p-4"><dd className="font-display text-4xl">{n ?? 0}</dd><dt className="text-sm text-muted">{label}</dt></div>
          ))}
        </dl>
        <div className="grid gap-x-10 md:grid-cols-2">
          <Section title="Monthly activity"><Bars rows={s.monthly.slice(-12).map((m) => ({ label: month(m.month), value: m.count }))} /></Section>
          {!year && <Section title="Year by year"><Bars rows={s.yearly.map((y) => ({ label: y.name, value: y.count }))} /></Section>}
          <Section title="What you log"><Bars rows={s.categories.map((c) => ({ label: TYPE_LABEL[c.name], value: c.count }))} /></Section>
          <Section title="Favorite genres"><Bars rows={s.genres.map((g) => ({ label: g.name, value: g.count }))} /></Section>
          {scale !== "none" && <>
            <Section title="Highest-rated genres"><Bars max={10} rows={s.top_rated_genres.map((g) => ({ label: g.name, value: g.average, shown: scale === "10" ? g.average.toFixed(1) : (g.average / 2).toFixed(1) }))} /></Section>
            <Section title="Average rating over time"><Bars max={10} rows={s.average_ratings.slice(-12).map((m) => ({ label: month(m.month), value: m.average, shown: scale === "10" ? m.average.toFixed(1) : (m.average / 2).toFixed(1) }))} /></Section>
          </>}
          <Section title="Films by release year"><Bars rows={s.movies_by_release_year.slice(-15).map((y) => ({ label: y.name, value: y.count }))} /></Section>
        </div>
        {s.highlights.length > 0 && <Section title={year ? "Your standouts" : "All-time standouts"}><Shelf>{s.highlights.map((e) => <Tile key={e.id} media={e.media} note={ratingText(e.rating, scale) || "Favorite"} />)}</Shelf></Section>}
      </>}</Query>
    </>
  );
}
