/**
 * Local persistence for favourites, saved itineraries and preferences.
 *
 * Deliberately dependency-free and defensive: corrupt or unavailable
 * localStorage must never break the UI.
 */

export let storageKey = "hta.v1";
export function scopeStorage(uid:string) { storageKey = "hta.v1." + encodeURIComponent(uid); }

export interface PersistedState {
  favourites: string[];
  itineraries: unknown[];
  language: string;
  textScale: number;
  voiceReplies: boolean;
}

export const DEFAULT_STATE: PersistedState = {
  favourites: [],
  itineraries: [],
  language: "en",
  textScale: 1,
  voiceReplies: false,
};

function available(): boolean {
  try {
    const probe = "__hta_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export const storageAvailable = available();

export function loadState(): PersistedState {
  if (!storageAvailable) return { ...DEFAULT_STATE };
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      favourites: Array.isArray(parsed.favourites) ? parsed.favourites.filter((x) => typeof x === "string") : [],
      itineraries: Array.isArray(parsed.itineraries) ? parsed.itineraries : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveState(state: PersistedState): void {
  if (!storageAvailable) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    /* quota or privacy mode — the in-memory state still works */
  }
}
