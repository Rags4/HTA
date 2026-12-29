import {
  doc, onSnapshot, runTransaction, serverTimestamp, updateDoc,
  type DocumentData, type Firestore,
} from "firebase/firestore";
import { languageByCode } from "../i18n/languages.ts";

export type Preferences = { language: string; textScale: number; voiceReplies: boolean };
export type PreferenceSync = {
  values: Preferences;
  change: (patch: Partial<Preferences>) => void;
};

export function preferences(data: DocumentData): Preferences {
  return {
    language: languageByCode.has(data.language) ? data.language : "en",
    textScale: Number.isFinite(data.textScale) && data.textScale >= 0.75 && data.textScale <= 2
      ? data.textScale : 1,
    voiceReplies: data.voiceReplies === true,
  };
}

export function customerRecords(db: Firestore, uid: string) {
  const profile = doc(db, "users", uid);
  const settings = doc(profile, "preferences", "default");
  return {
    initialize(displayName: string | null, initial: Preferences) {
      return runTransaction(db, async tx => {
        const existing = await tx.get(profile);
        const saved = await tx.get(settings);
        if (!existing.exists()) {
          tx.set(profile, {
            displayName: displayName?.trim().slice(0, 80) || "Traveller",
            updatedAt: serverTimestamp(),
          });
        }
        if (!saved.exists()) tx.set(settings, preferences(initial));
      });
    },
    rename(name: string) {
      const displayName = name.trim();
      if (!displayName || displayName.length > 80) throw Error("Invalid display name");
      return updateDoc(profile, {displayName, updatedAt: serverTimestamp()});
    },
    change(patch: Partial<Preferences>) {
      return updateDoc(settings, patch);
    },
    watch(
      receive: (name: string, values: Preferences, status: string) => void,
      fail: () => void,
    ) {
      let name = "";
      let values: Preferences | undefined;
      const states = ["Loading", "Loading"];
      const notify = () => {
        if (name && values) receive(name, values, states.includes("Saving") ? "Saving"
          : states.includes("Cached") ? "Cached" : "Synced");
      };
      const stops = [profile, settings].map((ref, i) =>
        onSnapshot(ref, {includeMetadataChanges: true}, snapshot => {
          if (!snapshot.exists()) return fail();
          states[i] = snapshot.metadata.hasPendingWrites ? "Saving"
            : snapshot.metadata.fromCache ? "Cached" : "Synced";
          if (i === 0) name = snapshot.data().displayName;
          else values = preferences(snapshot.data());
          notify();
        }, fail)
      );
      return () => stops.forEach(stop => stop());
    },
  };
}
