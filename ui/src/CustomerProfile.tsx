import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { auth } from "./services/firebaseAuth";
import { customerRecords, type Preferences } from "./services/customerRecords";
import { loadState, storageAvailable, storageKey } from "./services/storage";
import { detectLanguage, languages } from "./i18n/languages";
import { AppStateProvider } from "./context/AppStateContext";

const db = getFirestore(auth.app);
if (import.meta.env.DEV && import.meta.env.VITE_HTA_LOCAL_PREVIEW === "true") {
  connectFirestoreEmulator(db, "127.0.0.1", 8195);
}

type Account = {name: string; values: Preferences; status: string};

export default function CustomerProfile({uid, children}: {uid:string; children:ReactNode}) {
  const records = useMemo(() => customerRecords(db, uid), [uid]);
  const [account, setAccount] = useState<Account>();
  const [attempt, retry] = useState(0);
  const [error, setError] = useState(false);
  const [draft, edit] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    const fail = () => { if (active) setError(true); };
    async function connect() {
      const user = auth.currentUser;
      if (!user || user.uid !== uid) return fail();
      const initial = loadState();
      if (!storageAvailable || !localStorage.getItem(storageKey)) initial.language = detectLanguage();
      await records.initialize(user.displayName, initial);
      if (!active || auth.currentUser?.uid !== uid) return;
      stop = records.watch((name, values, status) => {
        if (active) setAccount({name, values, status});
      }, fail);
    }
    void connect().catch(fail);
    return () => { active = false; stop?.(); };
  }, [uid, records, attempt]);

  const change = useCallback((patch: Partial<Preferences>) => {
    void records.change(patch).catch(() => setError(true));
  }, [records]);

  if (error) return <div role="alert" className="m-6 rounded-xl bg-white p-6">
    Profile sync failed. Check your connection and retry.
    <button className="ml-3 underline" onClick={() => {
      setError(false); setAccount(undefined); retry(n => n + 1);
    }}>Retry sync</button>
  </div>;
  if (!account) return <p role="status" className="p-6">Loading your profile…</p>;
  const {name, values, status} = account;
  const scale = Math.round(values.textScale * 100);
  return <AppStateProvider sync={{values, change}}>
    <details className="border-b border-line bg-parchment text-ink">
      <summary className="container-h flex cursor-pointer flex-wrap items-center justify-between gap-2 py-3">
        <span className="max-w-full truncate font-semibold">Profile &amp; preferences · {name}</span>
        <span className="text-sm text-forest" role="status">{status} · Edit settings</span>
      </summary>
      <div className="container-h grid gap-5 pb-6 md:grid-cols-2">
        <form className="grid gap-2" onSubmit={async event => {
          event.preventDefault();
          if (!draft?.trim() || saving) return;
          setSaving(true);
          try { await records.rename(draft); edit(null); }
          catch { setError(true); }
          finally { setSaving(false); }
        }}>
          <label htmlFor="profile-name">Display name</label>
          <div className="flex gap-2">
            <input id="profile-name" className="min-w-0 flex-1 rounded-lg border p-2" required
              autoComplete="nickname" maxLength={80} value={draft ?? name} disabled={saving}
              onChange={event => edit(event.target.value)} />
            <button className="rounded-lg bg-forest px-4 text-white disabled:opacity-50"
              disabled={saving || !draft?.trim() || draft.trim() === name}>Save</button>
          </div>
        </form>
        <label className="grid gap-2">Preferred language
          <select className="rounded-lg border p-2" value={values.language}
            onChange={event => change({language:event.target.value})}>
            {languages.map(lang => <option key={lang.code} value={lang.code}>{lang.label}</option>)}
          </select>
        </label>
        <label className="grid gap-2">Text size
          <select className="rounded-lg border p-2" value={scale}
            onChange={event => change({textScale:Number(event.target.value)/100})}>
            {[...new Set([90,100,110,125,150,175,200,scale])].sort((a,b)=>a-b).map(n =>
              <option key={n} value={n}>{n}%</option>)}
          </select>
        </label>
        <label className="flex items-center gap-3">
          <input type="checkbox" className="h-5 w-5 accent-forest" checked={values.voiceReplies}
            onChange={event => change({voiceReplies:event.target.checked})}/>
          Read assistant replies aloud when supported
        </label>
      </div>
    </details>
    {children}
  </AppStateProvider>;
}
