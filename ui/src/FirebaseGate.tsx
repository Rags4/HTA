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
  const [visible,setVisible] = useState(false);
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
    setVisible(false);
    setEmail("");
    setMode("login");
  });
  const change = (next:Mode) => { setVisible(false); setMode(next); setNotice(""); };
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
  return <main className="auth-page">
    <aside className="auth-photo">
      <div className="flex items-center gap-3 font-semibold tracking-wide">
        <img src="/hta-192.png" width="48" height="48" alt="" className="rounded-xl"/>
        Heritage Tourism Assistant
      </div>
      <p className="hidden text-sm tracking-wide lg:block">Taj Mahal · Agra, India</p>
    </aside>
    <section className="auth-panel">
      <h1 aria-live="polite" className="mb-2 text-4xl font-semibold text-maroon">{blocked ? "Session unavailable" : title}</h1>
      {!blocked && <p className="mb-6 text-sm text-ink-soft">{mode==="login" ? <>New to HTA? <button type="button" disabled={busy} className="px-1 font-semibold text-forest underline underline-offset-4" onClick={()=>change("register")}>Create account</button></> : mode==="register" ? "Use your email and choose a password for HTA." : "Enter your email to receive a password reset link."}</p>}
      {blocked ? <div className="grid gap-4">
        <p>We couldn't verify this session with HTA. Retry or sign out to switch accounts.</p>
        <button onClick={()=>retry(n=>n+1)}>Retry verification</button>
        <button onClick={logout}>Sign out</button>
      </div> : <form onSubmit={event=>{
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const password = String(fields.get("password") ?? "");
        if (mode === "register" && password !== fields.get("confirm")) {
          setNotice("Passwords do not match. Please try again.");
          return;
        }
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
        <fieldset disabled={busy} className="grid gap-3 disabled:opacity-60">
          <label>Email address<input type="email" name="email" autoCapitalize="none" autoComplete="email" required value={email}
            onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-lg border p-3"/></label>
          {mode !== "recover" && <>
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="password">Password</label>
                <button type="button" className="min-h-11 px-2 text-sm font-semibold text-forest" aria-pressed={visible}
                  onClick={()=>setVisible(!visible)}>{visible?"Hide":"Show"} password</button>
              </div>
              <input key={mode} id="password" type={visible?"text":"password"} name="password"
                minLength={mode==="register"?8:undefined} required autoComplete={mode==="register"?"new-password":"current-password"}
                placeholder={mode==="register"?"At least 8 characters":undefined}/>
            </div>
            {mode==="register" && <label>Confirm password<input type={visible?"text":"password"} name="confirm" required autoComplete="new-password"/></label>}
          </>}
          <button className="rounded-lg bg-maroon p-3 font-semibold text-white" type="submit">
            {busy ? "Please wait…" : mode==="recover"?"Send reset link":title}
          </button>
          {mode !== "recover" && <button type="button" className="rounded-lg border p-3 font-semibold"
            onClick={()=>void perform(()=>signInWithPopup(auth,new GoogleAuthProvider()))}><span aria-hidden="true" className="mr-2 text-lg font-bold text-blue-700">G</span>Continue with Google</button>}
          {mode==="login" && <button type="button" onClick={()=>change("recover")}>Forgot password?</button>}
          {mode!=="login" && <button type="button" className="min-h-11 font-semibold text-forest underline underline-offset-4"
            onClick={()=>change("login")}>Back to sign in</button>}
        </fieldset>
      </form>}
      <p className="mt-3 text-sm text-maroon empty:hidden" role="status">{notice}</p>
    </section>
  </main>;
}
