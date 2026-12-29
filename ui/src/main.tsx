import { firebaseLogin, privatePilot, unlock } from "@/services/pilot";
import { lazy, Suspense, StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "@/App";
import { AppStateProvider } from "@/context/AppStateContext";
import "@/index.css";

const FirebaseGate = lazy(() => import("./FirebaseGate"));

function PilotGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!privatePilot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (firebaseLogin) return <Suspense fallback={<p>Loading sign-in…</p>}><FirebaseGate>{children}</FirebaseGate></Suspense>;
  if (ready) return <AppStateProvider>{children}</AppStateProvider>;
  return <form className="mx-auto mt-24 grid max-w-sm gap-4 p-6" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.querySelector("input")!;
    setBusy(true);
    try {
      await unlock(input.value);
      setReady(true);
    } catch {
      setError("Check your access code or wait a minute and retry.");
    } finally {
      setBusy(false);
    }
  }}>
    <label htmlFor="pilot">HTA customer access code</label>
    <input className="rounded border p-3" id="pilot" type="password" required autoComplete="off" />
    <button className="rounded bg-teal-800 p-3 text-white" disabled={busy}>
      {busy ? "Connecting..." : "Connect"}
    </button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

// Optional during the migration. Authentication remains with the pilot gate.
if (!firebaseLogin && import.meta.env.VITE_FIREBASE_WEB_API_KEY) {
  void import("./services/firebase").then(({ htaFirebase }) =>
    htaFirebase(import.meta.env.VITE_FIREBASE_WEB_API_KEY)
  ).catch(() => console.error("HTA Firebase initialization failed"));
}

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root was not found in index.html");

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <PilotGate>
        <App />
      </PilotGate>
    </BrowserRouter>
  </StrictMode>,
);
