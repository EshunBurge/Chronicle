import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Check, Field, Input, PageHeader, Query, Section, Select } from "../components/ui";
import { api, refreshQueueState, session, syncNow, write } from "../lib/api";
import { statusLabel } from "../lib/format";
import { useProfile } from "../lib/hooks";
import { dropOp, listOps, saveOp, type Op } from "../lib/offline";
import { useUI, type Theme } from "../lib/store";
import { STATUSES, type Profile } from "../lib/types";
import { saveProfile } from "./Profile";

export default function SettingsPage({ onSignedOut }: { onSignedOut(): void }) {
  return <Query query={useProfile()}>{(p) => <View profile={p} onSignedOut={onSignedOut} />}</Query>;
}

async function enablePush(publicKey: string) {
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Notifications are blocked in this browser.");
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) throw new Error("Install or reload the app first (notifications need the production build).");
  const raw = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) });
  const { endpoint, keys } = subscription.toJSON();
  await api("POST", "/push/subscribe", { endpoint, keys });
}

function View({ profile, onSignedOut }: { profile: Profile; onSignedOut(): void }) {
  const { theme, setTheme, say, install, pending, problems } = useUI();
  const [labels, setLabels] = useState(profile.status_labels);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const save = (patch: object) => saveProfile(patch).then(() => say("Saved")).catch((e) => say(e.message));
  const link = "inline-flex h-10 items-center rounded-md border border-rule bg-sheet px-4 text-sm font-medium";

  return (
    <div className="max-w-2xl">
      <PageHeader title="Settings" />
      <Section title="Appearance and ratings">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Theme"><Select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}><option value="system">Match my device</option><option value="light">Light</option><option value="dark">Dark</option></Select></Field>
          <Field label="Rating scale"><Select value={profile.rating_scale} onChange={(e) => save({ rating_scale: e.target.value })}><option value="5">5 stars</option><option value="10">10 points</option><option value="none">No ratings</option></Select></Field>
        </div>
      </Section>
      <Section title="Status names">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void save({ status_labels: Object.fromEntries(Object.entries(labels).filter(([, v]) => v?.trim())) }); }}>
          {STATUSES.map((s) => <Field key={s} label={statusLabel(s)}><Input maxLength={40} placeholder={statusLabel(s)} value={labels[s] ?? ""} onChange={(e) => setLabels({ ...labels, [s]: e.target.value })} /></Field>)}
          <Button type="submit" className="self-end">Save names</Button>
        </form>
      </Section>
      <Section title="Notifications">
        <p className="mb-3 text-sm text-muted">All off unless you turn them on. At most one a day or so.</p>
        {!profile.push_public_key ? <p className="text-sm">This server has not set up push notifications yet. It needs VAPID keys (see the README).</p> :
          <div className="grid gap-2">
            {([["reading_reminder", "Reading reminders"], ["weekly_reflection", "Weekly reflection reminder"], ["monthly_recap", "Monthly recap"], ["want_list", "Reminders from my want list"]] as const).map(([key, label]) => (
              <Check key={key} label={label} checked={profile.notifications[key]} onChange={async (e) => {
                const on = e.target.checked;
                try { if (on) await enablePush(profile.push_public_key); await save({ notifications: { [key]: on } }); } catch (err) { say((err as Error).message); }
              }} />
            ))}
          </div>}
      </Section>
      <Section title="Install">
        {install ? <Button variant="primary" onClick={install}>Install Chronicle</Button> :
          <p className="text-sm text-muted">Use your browser's “Install app” option. On iPhone or iPad, tap Share, then “Add to Home Screen”.</p>}
      </Section>
      <section id="sync" className="mb-12"><h2 className="mb-3">Sync</h2><SyncPanel key={`${pending}-${problems}`} /></section>
      <Section title="Your data">
        <div className="flex flex-wrap gap-2"><a className={link} href="/api/export?format=json" download>Export JSON</a><a className={link} href="/api/export?format=csv" download>Export CSV</a></div>
        <p className="mt-2 text-sm text-muted">Exports include your writing. Uploaded images are not included.</p>
      </Section>
      <Section title="Account">
        <p className="mb-3 text-sm text-muted">Signed in as {profile.email}</p>
        <Button onClick={async () => {
          const waiting = await listOps(session.userId);
          if (waiting.length && !confirm(`${waiting.length} change(s) have not synced and will be lost. Sign out anyway?`)) return;
          try { await api("POST", "/auth/logout"); } catch (e) { return say((e as Error).message); }
          await Promise.all(waiting.map((o) => dropOp(o.qid)));
          onSignedOut();
        }}>Sign out</Button>
      </Section>
      <Section title="Change password"><ChangePassword /></Section>
      <p className="mb-12 text-sm"><Link to="/privacy" className="underline">Privacy</Link></p>
      <Section title="Delete account">
        <p className="mb-3 text-sm">This permanently removes your account, library, reflections, journal, collections and images. It cannot be undone. Export first if you want a copy.</p>
        <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => {
          e.preventDefault(); setError("");
          if (!confirm("Permanently delete your account and everything in it?")) return;
          try { await api("POST", "/account/delete", { password }); await Promise.all((await listOps(session.userId)).map((o) => dropOp(o.qid))); onSignedOut(); }
          catch (err) { setError((err as Error).message); }
        }}>
          <Field label="Your password"><Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Button type="submit" variant="danger">Delete my account</Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-mark">{error}</p>}
      </Section>
    </div>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean }>();
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault(); setNote(undefined);
      try {
        await api("POST", "/auth/password-change", { current_password: current, new_password: next });
        setCurrent(""); setNext(""); setNote({ text: "Password changed. Other devices are signed out." });
      } catch (err) { setNote({ text: (err as Error).message, bad: true }); }
    }}>
      <Field label="Current password"><Input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New password, at least 10 characters"><Input type="password" required minLength={10} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <Button type="submit" className="justify-self-start">Change password</Button>
      {note && <p role={note.bad ? "alert" : "status"} className={`text-sm sm:col-span-2 ${note.bad ? "text-mark" : "text-accent"}`}>{note.text}</p>}
    </form>
  );
}

/** Nothing is resolved automatically: the person sees both versions and chooses. */
function SyncPanel() {
  const [ops, setOps] = useState<Op[]>([]);
  const load = () => listOps(session.userId).then(setOps);
  useEffect(() => { void load(); }, []);
  const done = async () => { await refreshQueueState(); await load(); await syncNow(); };
  if (!ops.length) return <p className="text-sm text-muted">Everything is synced.</p>;
  const text = (value: Record<string, any> | undefined) => String(value?.body_html ?? value?.review ?? "").replace(/<[^>]+>/g, " ").trim() || "(no text change)";

  async function keepBoth(op: Op) {
    const current = op.conflict!;
    const { version, ...mine } = op.body!;
    if (op.path.startsWith("/reflections/")) {
      const base = Object.fromEntries(["title", "body_html", "entry_date", "mood", "prompt", "private_notes", "quotes", "spoiler", "experience_id"].map((k) => [k, mine[k] ?? current[k]]));
      await write("POST", "/reflections", { ...base, id: crypto.randomUUID() }, "Copy of a reflection");
    } else {
      const base = Object.fromEntries(["title", "body_html", "entry_at", "mood", "tags"].map((k) => [k, mine[k] ?? current[k]]));
      await write("POST", "/journal", { ...base, media_ids: mine.media_ids ?? current.media.map((m: { id: string }) => m.id), id: crypto.randomUUID() }, "Copy of a journal entry");
    }
    await dropOp(op.qid);
    await done();
  }

  return (
    <ul className="grid gap-3">{ops.map((op) => (
      <li key={op.qid} className="border border-rule bg-sheet p-3">
        <p className="font-medium">{op.label}</p>
        {op.conflict ? <>
          <p className="text-sm text-mark">Changed on another device since you edited it.</p>
          <div className="my-2 grid gap-3 text-sm sm:grid-cols-2">
            <div><p className="text-muted">Yours</p><p className="max-h-40 overflow-auto font-reading">{text(op.body)}</p></div>
            <div><p className="text-muted">Saved on the server</p><p className="max-h-40 overflow-auto font-reading">{text(op.conflict)}</p></div>
          </div>
          <div className="flex flex-wrap gap-2">
            {/^\/(reflections|journal)\//.test(op.path) && <Button size="sm" variant="primary" onClick={() => keepBoth(op)}>Keep both</Button>}
            <Button size="sm" onClick={async () => { if (confirm("Replace the server copy with yours?")) { const { conflict, ...rest } = op; await saveOp({ ...rest, body: { ...op.body, version: conflict!.version } }); await done(); } }}>Use mine</Button>
            <Button size="sm" onClick={async () => { if (confirm("Discard your version?")) { await dropOp(op.qid); await done(); } }}>Use the server's</Button>
          </div>
        </> : op.error ? <>
          <p className="text-sm text-mark">{op.error}</p>
          {op.body && <details className="text-sm"><summary>What you wrote</summary><pre className="whitespace-pre-wrap break-words">{JSON.stringify(op.body, null, 2)}</pre></details>}
          <div className="mt-2 flex gap-2">
            <Button size="sm" onClick={async () => { const { error, ...rest } = op; await saveOp(rest); await done(); }}>Try again</Button>
            <Button size="sm" variant="danger" onClick={async () => { if (confirm("Discard this change?")) { await dropOp(op.qid); await done(); } }}>Discard</Button>
          </div>
        </> : <p className="text-sm text-muted">Waiting for a connection.</p>}
      </li>
    ))}</ul>
  );
}
