import { useParams } from "react-router-dom";
import { Shelf } from "../components/media";
import { Cover } from "../components/media";
import { Query, Section } from "../components/ui";
import { useApi } from "../lib/hooks";
import type { Media } from "../lib/types";

interface PublicProfile {
  display_name: string; username: string; bio: string;
  collections: { id: string; title: string; description: string; items: Media[] }[];
  reviews: { media: Media; review: string; rating: number | null }[];
}

export default function Public() {
  const { username } = useParams();
  const query = useApi<PublicProfile>(["public", username], `/public/${username}`);
  return (
    <main className="mx-auto max-w-4xl p-6">
      <Query query={query}>{(p) => <>
        <header className="mb-10 border-b border-rule pb-6"><h1>{p.display_name || p.username}</h1><p className="mt-2 max-w-xl text-muted">{p.bio}</p></header>
        {p.collections.map((c) => <Section key={c.id} title={c.title}><p className="mb-4 text-muted">{c.description}</p>
          <Shelf>{c.items.map((m) => <div key={m.id}><Cover media={m} className="w-full" /><p className="mt-2 font-display text-lg">{m.title}</p><p className="text-xs text-muted">{m.creator}</p></div>)}</Shelf></Section>)}
        {p.reviews.length > 0 && <Section title="Reviews">{p.reviews.map((r, i) => <article key={i} className="flex gap-4 border-b border-rule py-4"><Cover media={r.media} className="w-16 self-start" /><div><h3>{r.media.title}</h3><p className="prose-journal whitespace-pre-wrap">{r.review}</p></div></article>)}</Section>}
        {!p.collections.length && !p.reviews.length && <p className="text-muted">Nothing has been shared here yet.</p>}
      </>}</Query>
    </main>
  );
}
