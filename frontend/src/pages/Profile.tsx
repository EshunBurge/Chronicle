import { useState } from "react";
import { Shelf, Tile } from "../components/media";
import { Button, Check, Chip, Field, Input, PageHeader, Query, Section, Textarea } from "../components/ui";
import { api, queryClient, upload } from "../lib/api";
import { fmtDate, TYPE_LABEL } from "../lib/format";
import { useProfile } from "../lib/hooks";
import { useUI } from "../lib/store";
import { MEDIA_TYPES, type Profile } from "../lib/types";

export async function saveProfile(patch: object) {
  queryClient.setQueryData(["profile"], await api("PATCH", "/profile", patch));
}

export default function ProfilePage() {
  return <Query query={useProfile()}>{(p) => <View profile={p} />}</Query>;
}

function View({ profile }: { profile: Profile }) {
  const say = useUI((s) => s.say);
  const [f, setF] = useState({ display_name: profile.display_name, username: profile.username, bio: profile.bio, genres: profile.favorite_genres.join(", ") });
  const [cats, setCats] = useState(profile.favorite_categories);
  const [isPublic, setPublic] = useState(profile.is_public);
  const save = (patch: object) => saveProfile(patch).then(() => say("Profile saved")).catch((e) => say(e.message));
  return (
    <>
      <PageHeader title={profile.display_name || "Your profile"} intro={`Joined ${fmtDate(profile.joined)}. ${profile.total_experiences} experiences logged.`} />
      <form className="mb-12 grid max-w-xl gap-4" onSubmit={(e) => {
        e.preventDefault();
        void save({ display_name: f.display_name, username: f.username, bio: f.bio, is_public: isPublic, favorite_categories: cats, favorite_genres: f.genres.split(",").filter((g) => g.trim()) });
      }}>
        <div className="flex items-center gap-4">
          {profile.avatar ? <img src={profile.avatar} alt="Your profile" className="h-20 w-20 rounded-full object-cover" /> : <div aria-hidden className="grid h-20 w-20 place-items-center rounded-full bg-accent font-display text-3xl text-on-accent">{(profile.display_name || profile.email)[0].toUpperCase()}</div>}
          <Field label="Profile image"><input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) upload(file).then((i) => save({ avatar_image_id: i.id })).catch(() => say("That image could not be uploaded.")); }} /></Field>
        </div>
        <Field label="Display name"><Input maxLength={80} value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
        <Field label="Username: 3 to 32 lowercase letters, numbers or _"><Input pattern="[a-z0-9_]{3,32}" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} /></Field>
        <Field label="Bio"><Textarea rows={3} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
        <fieldset><legend className="mb-2 text-sm text-muted">Favorite categories</legend><div className="flex flex-wrap gap-2">{MEDIA_TYPES.map((t) => <Chip key={t} active={cats.includes(t)} onClick={() => setCats(cats.includes(t) ? cats.filter((c) => c !== t) : [...cats, t])}>{TYPE_LABEL[t]}</Chip>)}</div></fieldset>
        <Field label="Favorite genres"><Input value={f.genres} onChange={(e) => setF({ ...f, genres: e.target.value })} /></Field>
        <Check label="Public profile: show only the collections and reviews I marked public" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
        {profile.is_public && profile.username && <a className="text-sm text-accent underline" href={`/u/${profile.username}`}>View your public page</a>}
        {isPublic && !f.username && <p className="text-sm text-muted">Choose a username to get a public page.</p>}
        <Button type="submit" variant="primary" className="justify-self-start">Save profile</Button>
      </form>
      {(["book", "movie", "album"] as const).map((t) => (
        <Section key={t} title={`Favorite ${t === "movie" ? "films" : `${t}s`}`}>
          {profile.favorites[t]?.length ? <Shelf>{profile.favorites[t]!.map((m) => <Tile key={m.id} media={m} />)}</Shelf> : <p className="text-sm text-muted">Mark an experience as a favorite to show it here.</p>}
        </Section>
      ))}
    </>
  );
}
