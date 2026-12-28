import { privatePilot, unlock } from "@/services/pilot";
import { StrictMode, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "@/App";
import { AppStateProvider } from "@/context/AppStateContext";
import "@/index.css";

function PilotGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!privatePilot);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (ready) return children;
  return <form className="mx-auto mt-24 grid max-w-sm gap-4 p-6" onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.querySelector("input")!;
    setBusy(true);
    try {
      await unlock(input.value);
      setReady(true);
    } catch {
      setError("Check the pilot token and backend availability.");
    } finally {
      setBusy(false);
    }
  }}>
    <label htmlFor="pilot">HTA private pilot access token</label>
    <input className="rounded border p-3" id="pilot" type="password" required autoComplete="off" />
    <button className="rounded bg-teal-800 p-3 text-white" disabled={busy}>
      {busy ? "Connecting..." : "Connect"}
    </button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

const container = document.getElementById("root");
if (!container) throw new Error("Root element #root was not found in index.html");

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <PilotGate><AppStateProvider>
        <App />
      </AppStateProvider></PilotGate>
    </BrowserRouter>
  </StrictMode>,
);
