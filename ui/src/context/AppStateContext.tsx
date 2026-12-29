import type { PreferenceSync } from "../services/customerRecords";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { detectLanguage } from "@/i18n/languages";
import { translate, type TranslationKey } from "@/i18n/translations";
import { storageKey, loadState, saveState, storageAvailable, type PersistedState } from "@/services/storage";
import type { SavedItinerary } from "@/types/heritage";

interface AppStateValue {
  language: string;
  setLanguage: (code: string) => void;
  t: (key: TranslationKey) => string;

  favourites: string[];
  isFavourite: (id: string) => boolean;
  toggleFavourite: (id: string) => void;
  clearFavourites: () => void;

  itineraries: SavedItinerary[];
  saveItinerary: (itinerary: SavedItinerary) => void;
  removeItinerary: (id: string) => void;

  textScale: number;
  setTextScale: (value: number) => void;

  voiceReplies: boolean;
  setVoiceReplies: (value: boolean) => void;

  persistenceAvailable: boolean;
}

const AppStateContext = createContext<AppStateValue | null>(null);

function readInitial(): PersistedState {
  const stored = loadState();
  const hasStoredLanguage = storageAvailable && Boolean(window.localStorage?.getItem(storageKey));
  return { ...stored, language: hasStoredLanguage ? stored.language : detectLanguage() };
}

export function AppStateProvider({ children, sync }: { children: ReactNode; sync?: PreferenceSync }) {
  const [local, setState] = useState<PersistedState>(readInitial);
  const change = sync?.change;
  const state = useMemo(() => sync ? { ...local, ...sync.values } : local, [local, sync?.values]);
  const hydrated = useRef(Boolean(sync));

  // Persist after the first paint so the initial read is not immediately rewritten.
  useEffect(() => {
    if (!hydrated.current) {
      hydrated.current = true;
      return;
    }
    saveState(state);
  }, [state]);

  // Reflect language and text scale on the document for assistive tech.
  useEffect(() => {
    document.documentElement.lang = state.language;
    document.documentElement.style.setProperty("--text-scale", String(state.textScale));
    return () => { document.documentElement.style.removeProperty("--text-scale"); };
  }, [state.language, state.textScale]);

  const setLanguage = useCallback((code: string) => {
    if (change) change({ language: code });
    else setState((prev) => ({ ...prev, language: code }));
  }, [change]);

  const toggleFavourite = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      favourites: prev.favourites.includes(id)
        ? prev.favourites.filter((item) => item !== id)
        : [id, ...prev.favourites],
    }));
  }, []);

  const clearFavourites = useCallback(() => {
    setState((prev) => ({ ...prev, favourites: [] }));
  }, []);

  const saveItinerary = useCallback((itinerary: SavedItinerary) => {
    setState((prev) => ({
      ...prev,
      itineraries: [itinerary, ...prev.itineraries].slice(0, 12) as PersistedState["itineraries"],
    }));
  }, []);

  const removeItinerary = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      itineraries: (prev.itineraries as SavedItinerary[]).filter((item) => item.id !== id),
    }));
  }, []);

  const setTextScale = useCallback((value: number) => {
    if (change) change({ textScale: value });
    else setState((prev) => ({ ...prev, textScale: value }));
  }, [change]);

  const setVoiceReplies = useCallback((value: boolean) => {
    if (change) change({ voiceReplies: value });
    else setState((prev) => ({ ...prev, voiceReplies: value }));
  }, [change]);

  const t = useCallback((key: TranslationKey) => translate(state.language, key), [state.language]);

  const value = useMemo<AppStateValue>(
    () => ({
      language: state.language,
      setLanguage,
      t,
      favourites: state.favourites,
      isFavourite: (id: string) => state.favourites.includes(id),
      toggleFavourite,
      clearFavourites,
      itineraries: state.itineraries as SavedItinerary[],
      saveItinerary,
      removeItinerary,
      textScale: state.textScale,
      setTextScale,
      voiceReplies: state.voiceReplies,
      setVoiceReplies,
      persistenceAvailable: storageAvailable,
    }),
    [
      state.language,
      state.favourites,
      state.itineraries,
      state.textScale,
      state.voiceReplies,
      t,
      setLanguage,
      toggleFavourite,
      clearFavourites,
      saveItinerary,
      removeItinerary,
      setTextScale,
      setVoiceReplies,
    ],
  );

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateValue {
  const context = useContext(AppStateContext);
  if (!context) throw new Error("useAppState must be used inside <AppStateProvider>");
  return context;
}
