import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import Boundary from "./components/Boundary";
import "./index.css";
import { queryClient, syncNow } from "./lib/api";
import { applyTheme, useUI } from "./lib/store";

applyTheme(useUI.getState().theme);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(useUI.getState().theme));

window.addEventListener("online", () => { useUI.setState({ online: true }); void syncNow(); });
window.addEventListener("offline", () => useUI.setState({ online: false }));
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void syncNow(); });
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  useUI.setState({ install: () => { (event as any).prompt(); useUI.setState({ install: null }); } });
});

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data === "flush") void syncNow(); });
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((registration) => {
    if (!registration) return;
    const offer = () => useUI.setState({ update: () => {
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      registration.waiting?.postMessage("activate");
    } });
    if (registration.waiting && navigator.serviceWorker.controller) offer();
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) offer(); });
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL}><Boundary><App /></Boundary></BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
