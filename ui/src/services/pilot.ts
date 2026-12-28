const origin = (import.meta.env.VITE_HTA_API_URL ?? "").replace(/\/+$/, "");
export const privatePilot = import.meta.env.VITE_HTA_PRIVATE_API === "true";
let token = "";

export function backendFetch(url: string, init: RequestInit) {
  if (!privatePilot) return fetch(url, init);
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
    const response = await backendFetch(origin + "/health", { signal: AbortSignal.timeout(15000) });
    if (!response.ok || !(await response.json()).status) throw new Error();
  } catch {
    token = "";
    throw new Error("Check the pilot token and backend availability.");
  }
}
