import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { User } from "../App";
import { Button, Field, Input } from "../components/ui";
import { api } from "../lib/api";

type Mode = "login" | "register" | "forgot" | "reset";
const COPY: Record<Mode, [string, string]> = {
  login: ["Welcome back", "Sign in"], register: ["Start your Chronicle", "Create account"],
  forgot: ["Reset your password", "Send reset link"], reset: ["Choose a new password", "Save new password"],
};

export default function Auth({ onSignedIn }: { onSignedIn(u: User): void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(location.pathname === "/reset-password" ? "reset" : "login");
  const [form, setForm] = useState({ email: "", password: "", display_name: "", signup_code: "" });
  const config = useQuery({ queryKey: ["config"], queryFn: () => api<{ email_enabled: boolean; signup_code_required: boolean }>("GET", "/config") }).data;
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bind = (k: keyof typeof form) => ({ value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }) });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(""); setNote("");
    try {
      if (mode === "forgot") setNote((await api("POST", "/auth/password-reset", { email: form.email })).message);
      else if (mode === "reset") {
        await api("POST", "/auth/password-reset/confirm", { password: form.password });
        navigate("/", { replace: true }); setMode("login"); setNote("Password changed. Sign in with the new one.");
      } else {
        const body = mode === "login" ? { email: form.email, password: form.password } : form;
        const result = await api<User & { confirm?: boolean; message?: string }>("POST", `/auth/${mode}`, body);
        if (result.confirm) { setMode("login"); setNote(result.message!); }
        else onSignedIn(result);
      }
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  const go = (m: Mode) => { setMode(m); setError(""); setNote(""); };
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-12 p-6 md:grid-cols-2">
      <div>
        <p className="font-display text-7xl italic sm:text-8xl">Chronicle</p>
        <p className="mt-4 max-w-sm font-display text-2xl text-muted">A life, in everything you've experienced.</p>
        <p className="mt-6 max-w-sm border-t border-rule pt-4 text-sm text-muted">Keep the books, films, music and games that moved you, and what you thought about them at the time. Private unless you choose otherwise.</p>
      </div>
      <form onSubmit={submit} className="grid gap-4 border border-rule bg-sheet p-6">
        <h1 className="text-3xl!">{COPY[mode][0]}</h1>
        {mode === "register" && <Field label="Your name, optional"><Input autoComplete="name" maxLength={80} {...bind("display_name")} /></Field>}
        {mode !== "reset" && <Field label="Email"><Input type="email" required autoComplete="email" {...bind("email")} /></Field>}
        {mode !== "forgot" && <Field label={mode === "login" ? "Password" : "Password, at least 10 characters"}>
          <Input type="password" required minLength={mode === "login" ? 1 : 10} autoComplete={mode === "login" ? "current-password" : "new-password"} {...bind("password")} /></Field>}
        {mode === "register" && config?.signup_code_required && <Field label="Invite code"><Input required maxLength={100} autoComplete="off" {...bind("signup_code")} /></Field>}
        {error && <p role="alert" className="text-sm text-mark">{error}</p>}
        {note && <p role="status" className="text-sm text-accent">{note}</p>}
        <Button type="submit" variant="primary" disabled={busy}>{COPY[mode][1]}</Button>
        <div className="flex flex-wrap justify-between gap-2">
          {mode === "login" ? <><Button variant="link" onClick={() => go("register")}>Create an account</Button>{config?.email_enabled !== false && <Button variant="link" onClick={() => go("forgot")}>Forgot password?</Button>}</>
            : <Button variant="link" onClick={() => go("login")}>Back to sign in</Button>}
        </div>
        <p className="text-sm text-muted"><Link to="/privacy" className="underline">How your writing is kept private</Link></p>
      </form>
    </main>
  );
}
