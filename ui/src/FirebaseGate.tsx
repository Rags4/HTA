import { lazy, Suspense } from "react";
import { useEffect, useState, type ReactNode } from "react";
import {
  createUserWithEmailAndPassword, GoogleAuthProvider, onIdTokenChanged,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut,
} from "firebase/auth";
import { auth } from "./services/firebaseAuth";
import { backendFetch } from "./services/pilot";
import { scopeStorage } from "./services/storage";

const CustomerProfile = lazy(() => import("./CustomerProfile"));

type Mode = "login" | "register" | "recover";

export default function FirebaseGate({children}:{children:ReactNode}) {
  const [mode,setMode] = useState<Mode>("login");
  const [uid,setUid] = useState<string | null>();
  const [email,setEmail] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [blocked,setBlocked] = useState(false);
  const [attempt,retry] = useState(0);

  useEffect(() => {
    let generation = 0;
    const stop = onIdTokenChanged(auth, async user => {
      const current = ++generation;
      setBlocked(false);
      if (!user) { setUid(null); return; }
      setUid(previous => previous === user.uid ? previous : undefined);
      try {
        const res = await backendFetch("/api/v1/assistant/access",{signal:AbortSignal.timeout(12000)});
        if (!res.ok || (await res.json()).status !== true) throw Error();
        if (current !== generation || auth.currentUser !== user) return;
        scopeStorage(user.uid);
        setUid(user.uid);
      } catch {
        if (current !== generation) return;
        setUid(null);
        setBlocked(true);
      }
    });
    return () => { generation++; stop(); };
  },[attempt]);

  async function perform(action:()=>Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try { await action(); }
    catch (e) {
      const code = (e as {code?:string}).code;
      setNotice(code === "auth/popup-closed-by-user" ? "Google sign-in cancelled."
        : code === "auth/popup-blocked" ? "Allow pop-ups to sign in with Google."
        : code === "auth/weak-password" ? "Choose a stronger password."
        : code === "auth/too-many-requests" ? "Too many attempts. Please try again later."
        : "Could not complete this request. Check your details and connection, then retry.");
    } finally { setBusy(false); }
  }
  const logout = () => perform(async () => {
    await signOut(auth);
    setEmail("");
    setMode("login");
  });
  const change = (next:Mode) => { setMode(next); setNotice(""); };
  const title = mode === "recover" ? "Reset password" : mode === "register" ? "Create account" : "Sign in";
  if (uid === undefined) return <p className="p-8 text-center" role="status">Checking your session…</p>;
  if (uid) return <div key={uid}>
    <div className="flex justify-end gap-4 bg-forest px-5 py-2 text-sm text-white">
      <span role="status" className="truncate">{notice || auth.currentUser?.email}</span>
      <button type="button" disabled={busy} className="shrink-0 underline" onClick={logout}>Sign out</button>
    </div>
    <Suspense fallback={<p role="status">Loading your profile…</p>}>
      <CustomerProfile uid={uid}>{children}</CustomerProfile>
    </Suspense>
  </div>;
  return <main className="grid min-h-screen place-items-center bg-parchment p-5 text-ink">
    <section className="w-full max-w-md rounded-3xl border border-line bg-white p-8 shadow-lg">
      <p className="text-xs font-semibold uppercase tracking-widest text-maroon">Heritage Tourism Assistant</p>
      <h1 className="my-5 text-3xl font-semibold">{blocked ? "Session unavailable" : title}</h1>
      {blocked ? <div className="grid gap-4">
        <p>We couldn't verify this session with HTA. Retry or sign out to switch accounts.</p>
        <button onClick={()=>retry(n=>n+1)}>Retry verification</button>
        <button onClick={logout}>Sign out</button>
      </div> : <form onSubmit={event=>{
        event.preventDefault();
        const password = String(new FormData(event.currentTarget).get("password") ?? "");
        void perform(async()=>{
          if (mode === "recover") {
            await sendPasswordResetEmail(auth,email.trim()).catch(e=>{
              if (e.code !== "auth/user-not-found") throw e;
            });
            setNotice("If this email has an account, check your inbox for a reset link.");
          } else if (mode === "register") await createUserWithEmailAndPassword(auth,email.trim(),password);
          else await signInWithEmailAndPassword(auth,email.trim(),password);
        });
      }}>
        <fieldset disabled={busy} className="grid gap-4 disabled:opacity-60">
          <label>Email address<input type="email" autoComplete="email" required value={email}
            onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border p-3"/></label>
          {mode !== "recover" && <label>Password<input key={mode} type="password" name="password"
            minLength={mode==="register"?8:undefined} required autoComplete={mode==="register"?"new-password":"current-password"}
            placeholder={mode==="register"?"At least 8 characters":undefined} className="mt-1 w-full rounded-lg border p-3"/></label>}
          <button className="rounded-lg bg-maroon p-3 font-semibold text-white" type="submit">
            {busy ? "Please wait…" : mode==="recover"?"Send reset link":title}
          </button>
          {mode !== "recover" && <button type="button" className="rounded-lg border p-3 font-semibold"
            onClick={()=>void perform(()=>signInWithPopup(auth,new GoogleAuthProvider()))}>Continue with Google</button>}
          {mode==="login" && <button type="button" onClick={()=>change("recover")}>Forgot password?</button>}
          <button type="button" className="font-semibold text-forest underline"
            onClick={()=>change(mode==="login"?"register":"login")}>{mode==="login"?"Create account":"Back to sign in"}</button>
        </fieldset>
      </form>}
      <p className="mt-3 text-sm" role="status">{notice}</p>
    </section>
  </main>;
}
