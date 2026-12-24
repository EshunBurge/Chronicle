import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

export default function Privacy() {
  const config = useQuery({ queryKey: ["config"], queryFn: () => api<{ contact_email: string }>("GET", "/config") }).data;
  const h = "mt-8 mb-2 text-xl";
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link to="/" className="text-sm underline">Back to Chronicle</Link>
      <h1 className="mt-4">Privacy</h1>
      <p className="mt-4">Chronicle is a private journal. There are no ads, no analytics and no selling of data.</p>
      <h2 className={h}>What is stored</h2>
      <p>Your email address, a one-way hash of your password, your profile, and what you log, write and upload. One cookie keeps you signed in. A copy of what you have viewed, and any changes waiting to sync, are kept in this browser until you sign out.</p>
      <h2 className={h}>Who can read it</h2>
      <p>Other users cannot. Only what you mark public on a public profile is visible to others, and reflections and journal entries never are. The person who runs this server, and the companies hosting it, are technically able to read stored data: writing is not end-to-end encrypted.</p>
      <h2 className={h}>Other services</h2>
      <p>Searches for titles are sent from this server to catalog services (Open Library, MusicBrainz, Apple, and where enabled TMDB and IGDB). Cover images load in your browser directly from those services, so they can see your network address. Your writing is never sent to them.</p>
      <h2 className={h}>Your choices</h2>
      <p>In Settings you can export your data or permanently delete your account. Deleted data may remain in the host's backups for a while.</p>
      <p className="mt-4">Chronicle is not intended for children under 13.</p>
      {config?.contact_email && <p className="mt-4">Questions: <a className="underline" href={`mailto:${config.contact_email}`}>{config.contact_email}</a></p>}
    </main>
  );
}
