import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, BookOpen, CalendarDays, Compass, Home, Library, Menu, NotebookPen, Plus, Search, Settings, User } from "lucide-react";
import { Suspense, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useUI } from "../lib/store";
import LogDialog from "./LogDialog";
import { Button, cn, Dialog, Loading } from "./ui";

const PRIMARY = [
  ["/", "Home", Home], ["/chronicle", "My Chronicle", Library], ["/journal", "Journal", NotebookPen],
  ["/discover", "Discover", Compass], ["/collections", "Collections", BookOpen], ["/statistics", "Statistics", BarChart3],
  ["/calendar", "Calendar", CalendarDays], ["/search", "Search", Search],
] as const;
const SECONDARY = [["/profile", "Profile", User], ["/settings", "Settings", Settings]] as const;

function Item({ to, label, Icon, onClick }: { to: string; label: string; Icon: typeof Home; onClick?(): void }) {
  return (
    <NavLink to={to} end={to === "/"} onClick={onClick} className={({ isActive }) =>
      cn("flex items-center gap-3 rounded-md px-3 py-2 text-sm", isActive ? "bg-accent text-on-accent" : "text-muted hover:text-ink")}>
      <Icon size={17} aria-hidden />{label}
    </NavLink>
  );
}

export default function Layout() {
  const { openLog, online, pending, problems, update, toast, log } = useUI();
  const [more, setMore] = useState(false);
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    if (params.get("log")) { openLog(); params.delete("log"); setParams(params, { replace: true }); }
  }, [params, setParams, openLog]);

  const status = !online ? "You're offline. Changes are kept on this device." : pending ? `${pending} waiting to sync` : "";
  return (
    <div className="lg:grid lg:grid-cols-[15rem_1fr]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:bg-sheet focus:p-2">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-1 overflow-y-auto border-r border-rule p-4 lg:flex">
        <Link to="/" className="mb-4 px-3 font-display text-3xl italic">Chronicle</Link>
        <Button variant="primary" className="mb-4" onClick={() => openLog()}><Plus size={16} />Log Something</Button>
        <nav aria-label="Main" className="grid gap-1">{PRIMARY.map(([to, label, Icon]) => <Item key={to} to={to} label={label} Icon={Icon} />)}</nav>
        <nav aria-label="Account" className="mt-auto grid gap-1 border-t border-rule pt-3">{SECONDARY.map(([to, label, Icon]) => <Item key={to} to={to} label={label} Icon={Icon} />)}</nav>
      </aside>

      <div className="min-w-0">
        {(status || problems > 0 || update) && (
          <div role="status" className="flex flex-wrap items-center justify-center gap-3 border-b border-rule bg-sheet px-4 py-2 text-sm">
            {status && <span>{status}</span>}
            {problems > 0 && <Link to="/settings#sync" className="font-medium text-mark underline">{problems} {problems === 1 ? "change needs" : "changes need"} your decision</Link>}
            {update && <Button size="sm" onClick={update}>Update ready. Reload</Button>}
          </div>
        )}
        <header className="flex items-center justify-between border-b border-rule px-4 py-3 lg:hidden">
          <Link to="/" className="font-display text-2xl italic">Chronicle</Link>
          <Link to="/search" aria-label="Search" className="p-2"><Search size={20} /></Link>
        </header>
        <main id="main" className="mx-auto max-w-5xl px-4 pb-28 pt-8 sm:px-8 lg:pb-16">
          <Suspense fallback={<Loading />}>
            <motion.div key={location.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}><Outlet /></motion.div>
          </Suspense>
        </main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-rule bg-sheet pb-[env(safe-area-inset-bottom)] text-[11px] lg:hidden">
        {[PRIMARY[0], PRIMARY[1]].map(([to, label, Icon]) => <Tab key={to} to={to} label={label === "My Chronicle" ? "Chronicle" : label} Icon={Icon} />)}
        <button type="button" aria-label="Log Something" onClick={() => openLog()} className="mx-auto my-1 grid h-12 w-12 place-items-center rounded-full bg-accent text-on-accent"><Plus /></button>
        <Tab to="/journal" label="Journal" Icon={NotebookPen} />
        <button type="button" onClick={() => setMore(true)} className="flex flex-col items-center gap-1 py-2 text-muted"><Menu size={20} />More</button>
      </nav>
      {more && <Dialog title="More" onClose={() => setMore(false)}><nav className="grid gap-1">
        {[...PRIMARY.slice(3), ...SECONDARY].map(([to, label, Icon]) => <Item key={to} to={to} label={label} Icon={Icon} onClick={() => setMore(false)} />)}
      </nav></Dialog>}

      {log && <LogDialog />}
      <AnimatePresence>
        {toast && <motion.div role="status" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          className="fixed bottom-24 left-1/2 z-[60] w-max max-w-[90vw] -translate-x-1/2 rounded-md bg-ink px-4 py-2 text-sm text-paper lg:bottom-6">{toast}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

function Tab({ to, label, Icon }: { to: string; label: string; Icon: typeof Home }) {
  return (
    <NavLink to={to} end={to === "/"} className={({ isActive }) => cn("flex flex-col items-center gap-1 py-2", isActive ? "text-accent" : "text-muted")}>
      <Icon size={20} aria-hidden />{label}
    </NavLink>
  );
}
