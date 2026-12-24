/** Catalog searches, made straight from the browser. Only sources that need no secret key. */
import type { Found, Media, MediaType } from "./types";

async function json(url: string): Promise<any> {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000), credentials: "omit" });
  if (!response.ok) throw new Error(String(response.status));
  return response.json();
}
const yearOf = (v: unknown) => Number(/^\d{4}/.exec(String(v ?? ""))?.[0]) || null;

function found(type: MediaType, provider: string, external_id: unknown, title: string, f: Partial<Found> = {}): Found {
  return {
    type, provider, external_id: String(external_id), title: title.slice(0, 500),
    creator: (f.creator ?? "").slice(0, 500), year: f.year ?? null, cover_url: f.cover_url ?? "",
    genres: (f.genres ?? []).map((g) => g.toLowerCase().slice(0, 40)).slice(0, 8),
    details: Object.fromEntries(Object.entries(f.details ?? {}).filter(([, v]) => v)),
  };
}

const FIELDS = "key,title,author_name,first_publish_year,cover_i,isbn,number_of_pages_median,publisher,subject";
function book(d: any): Found {
  const cover = d.cover_i || d.cover_id;
  return found("book", "openlibrary", String(d.key).split("/").pop(), d.title, {
    creator: (d.author_name ?? (d.authors ?? []).map((a: any) => a.name)).slice(0, 3).join(", "),
    year: d.first_publish_year ?? null,
    cover_url: cover ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : "",
    genres: (d.subject ?? []).filter((s: string) => s.length < 30 && !/[:,]/.test(s)).slice(0, 5),
    details: { isbn: d.isbn?.[0], pages: d.number_of_pages_median, publisher: d.publisher?.[0] },
  });
}
const books = async (path: string, params: Record<string, string>) => {
  const data = await json(`https://openlibrary.org/${path}?${new URLSearchParams(params)}`);
  return (data.docs ?? data.works).filter((d: any) => d.title).map(book) as Found[];
};

async function albums(q: string) {
  const escaped = q.replace(/([+\-!(){}[\]^"~*?:\\/&|])/g, "\\$1");
  const data = await json(`https://musicbrainz.org/ws/2/release-group?${new URLSearchParams({ query: `${escaped} AND primarytype:(album OR ep)`, limit: "20", fmt: "json" })}`);
  return data["release-groups"].map((g: any) => found("album", "musicbrainz", g.id, g.title, {
    creator: (g["artist-credit"] ?? []).map((c: any) => c.name).filter(Boolean).join(", "),
    year: yearOf(g["first-release-date"]),
    cover_url: `https://coverartarchive.org/release-group/${g.id}/front-500`,
    genres: (g.tags ?? []).sort((a: any, b: any) => b.count - a.count).slice(0, 4).map((t: any) => t.name),
  })) as Found[];
}

async function podcasts(q: string) {
  const data = await json(`https://itunes.apple.com/search?${new URLSearchParams({ term: q, media: "podcast", limit: "20" })}`);
  return data.results.filter((p: any) => p.collectionName).map((p: any) => found("podcast", "itunes", p.collectionId, p.collectionName, {
    creator: p.artistName, year: yearOf(p.releaseDate), cover_url: p.artworkUrl600,
    genres: (p.genres ?? []).filter((g: string) => g !== "Podcasts"),
  })) as Found[];
}

const SOURCES: Partial<Record<MediaType, [string, (q: string) => Promise<Found[]>]>> = {
  book: ["Open Library", (q) => books("search.json", { q, limit: "20", fields: FIELDS })],
  album: ["MusicBrainz and Cover Art Archive", albums],
  podcast: ["Apple Podcasts directory", podcasts],
};
const FAILED = "The source did not respond. Try again, or add this by hand.";

export async function searchCatalog(type: MediaType, q: string) {
  const source = SOURCES[type];
  if (!source) return { results: [] as Found[], source: null, message: type === "custom" ? "Custom media is added by hand." : "Search is not set up for this type yet. Add it by hand." };
  try {
    return { results: await source[1](q), source: source[0], message: "" };
  } catch {
    return { results: [] as Found[], source: source[0], message: FAILED };
  }
}

export interface Section { type: MediaType; title: string; source: string; items: Found[]; message?: string }
async function section(type: MediaType, title: string, fetcher: () => Promise<Found[]>): Promise<Section> {
  const base = { type, title, source: "Open Library", items: [] as Found[] };
  try { return { ...base, items: await fetcher(), message: "" }; } catch { return { ...base, message: FAILED }; }
}
export const trendingBooks = () => section("book", "Popular books", () => books("trending/weekly.json", { limit: "18" }));
export const booksByGenre = (title: string, genre: string, year?: string) =>
  section("book", title, () => books("search.json", { subject: genre, sort: "rating", limit: "12", fields: FIELDS, ...(year ? { q: `first_publish_year:${Number(year)}` } : {}) }));

/** Extra detail fetched once, when something is first saved. */
export async function details(provider: string | null, id: string | null): Promise<Media["details"]> {
  try {
    if (provider === "openlibrary" && /^OL\d+W$/.test(id ?? "")) {
      const work = await json(`https://openlibrary.org/works/${id}.json`);
      const text = typeof work.description === "string" ? work.description : work.description?.value;
      return text ? { description: String(text).slice(0, 5000) } : {};
    }
  } catch { /* the entry is saved without the extra detail */ }
  return {};
}
