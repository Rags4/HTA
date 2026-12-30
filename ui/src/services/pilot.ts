const origin = (import.meta.env.VITE_HTA_API_URL ?? "").replace(/\/+$/, "");
export const firebaseLogin = import.meta.env.VITE_HTA_FIREBASE_AUTH === "true" ||
  (import.meta.env.VITE_HTA_FIREBASE_AUTH === undefined && !!import.meta.env.VITE_FIREBASE_WEB_API_KEY);
export const hybridAssistant = firebaseLogin || import.meta.env.VITE_HTA_HYBRID === "true";
const directPilot = import.meta.env.VITE_HTA_PRIVATE_API === "true";
export const privatePilot = hybridAssistant || directPilot;
let token = "";

export async function backendFetch(url: string, init: RequestInit) {
  if (hybridAssistant && /^\/api\/v1\/assistant\/(access|query|stream)$/.test(url)) {
    const bearer = firebaseLogin ? await (await import("./firebaseAuth")).auth.currentUser?.getIdToken() : token;
    if (!bearer) throw Error("Sign-in required");
    const headers = new Headers(init.headers);
    headers.set("Authorization", "Bearer " + bearer);
    return fetch(url, { ...init, headers, redirect:"error", credentials:"omit", mode:"same-origin" });
  }
  if (hybridAssistant && directPilot) throw Error("Separate pilot destinations are disabled");
  if (!directPilot) return fetch(url, init);
  const target = new URL(url);
  if (!token || target.protocol !== "https:" || target.origin !== origin) {
    throw new Error("Invalid private API destination or missing access token");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + token);
  return fetch(url, { ...init, headers, redirect: "error", credentials: "omit" });
}

export async function unlock(value: string) {
  token = value.trim();
  try {
    const response = await backendFetch(hybridAssistant ? "/api/v1/assistant/access" : origin + "/health", { signal: AbortSignal.timeout(15000) });
    if (!response.ok || !(await response.json()).status) throw new Error();
  } catch {
    token = "";
    throw new Error("Check the pilot token and backend availability.");
  }
}
