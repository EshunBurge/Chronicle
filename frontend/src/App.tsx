import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import { Empty, Loading } from "./components/ui";
import { api, ApiError, queryClient, refreshQueueState, session, syncNow } from "./lib/api";
import { forgetCache, startCache } from "./lib/cache";
import { useProfile } from "./lib/hooks";
import Auth from "./pages/Auth";
import Home from "./pages/Home";

const Chronicle = lazy(() => import("./pages/Chronicle"));
const MediaPage = lazy(() => import("./pages/Media"));
const Journal = lazy(() => import("./pages/Journal"));
const JournalEditor = lazy(() => import("./pages/JournalEditor"));
const Discover = lazy(() => import("./pages/Discover"));
const Collections = lazy(() => import("./pages/Collections"));
const CollectionPage = lazy(() => import("./pages/Collections").then((m) => ({ default: m.CollectionPage })));
const Statistics = lazy(() => import("./pages/Statistics"));
const CalendarPage = lazy(() => import("./pages/Calendar"));
const SearchPage = lazy(() => import("./pages/Search"));
const Profile = lazy(() => import("./pages/Profile"));
const Settings = lazy(() => import("./pages/Settings"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const Public = lazy(() => import("./pages/Public"));
const Privacy = lazy(() => import("./pages/Privacy"));

export type User = { id: string; email: string };
const remembered = {
  get(): User | null { try { return JSON.parse(localStorage.getItem("chronicle-user") ?? "null"); } catch { return null; } },
  set(user: User | null) {
    try { user ? localStorage.setItem("chronicle-user", JSON.stringify(user)) : localStorage.removeItem("chronicle-user"); } catch { /* offline sign-in only */ }
  },
};

export default function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const location = useLocation();

  const signedIn = useCallback(async (next: User) => {
    session.userId = next.id;
    remembered.set(next);
    await startCache(next.id);
    await refreshQueueState();
    setUser(next);
    void syncNow();
  }, []);
  const signedOut = useCallback(async () => {
    session.userId = "";
    remembered.set(null);
    await forgetCache();
    setUser(null);
  }, []);

  useEffect(() => {
    api<User>("GET", "/auth/me").then(signedIn).catch((error) => {
      const known = remembered.get();
      // Offline with a previous sign-in on this device: open the cached Chronicle.
      if (error instanceof ApiError && error.status !== 401 && known) void signedIn(known);
      else setUser(null);
    });
    // An expired session keeps the offline queue; it is sent after signing in again.
    const expired = () => {
      session.userId = "";
      remembered.set(null);
      queryClient.clear(); // never show one account's data to the next person who signs in
      setUser(null);
    };
    window.addEventListener("chronicle:signed-out", expired);
    return () => window.removeEventListener("chronicle:signed-out", expired);
  }, [signedIn]);

  if (location.pathname === "/privacy") return <Suspense fallback={<Loading />}><Privacy /></Suspense>;
  if (location.pathname.startsWith("/u/")) return <Suspense fallback={<Loading />}><Routes><Route path="/u/:username" element={<Public />} /></Routes></Suspense>;
  if (user === undefined) return <div className="p-8"><Loading /></div>;
  if (user === null) return <Auth onSignedIn={signedIn} />;

  return (
    <Routes>
      <Route path="/welcome" element={<Suspense fallback={<Loading />}><Onboarding /></Suspense>} />
      <Route element={<Layout />}>
        <Route path="/" element={<Gate><Home /></Gate>} />
        <Route path="/chronicle" element={<Chronicle />} />
        <Route path="/media/:id" element={<MediaPage />} />
        <Route path="/journal" element={<Journal />} />
        <Route path="/journal/:id" element={<JournalEditor />} />
        <Route path="/discover" element={<Discover />} />
        <Route path="/collections" element={<Collections />} />
        <Route path="/collections/:id" element={<CollectionPage />} />
        <Route path="/statistics" element={<Statistics />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<Settings onSignedOut={signedOut} />} />
        <Route path="/reset-password" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Empty title="There is no page here" />} />
      </Route>
    </Routes>
  );
}

/** New accounts see the welcome steps once; every step can be skipped. */
function Gate({ children }: { children: React.ReactNode }) {
  const profile = useProfile().data;
  return profile && !profile.onboarded ? <Navigate to="/welcome" replace /> : <>{children}</>;
}
