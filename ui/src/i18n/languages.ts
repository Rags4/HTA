import type { LanguageOption } from "@/types/heritage";

/**
 * Languages offered by the prototype.
 *
 * `translated` marks locales that ship a hand-written UI string set. The app
 * falls back to English for anything missing and says so in the language
 * panel, rather than pretending a locale is complete.
 */
export const languages: LanguageOption[] = [
  { code: "en", label: "English", englishLabel: "English", translated: true },
  { code: "ta", label: "தமிழ்", englishLabel: "Tamil", translated: true },
  { code: "hi", label: "हिन्दी", englishLabel: "Hindi", translated: true },
  { code: "ml", label: "മലയാളം", englishLabel: "Malayalam", translated: true },
  { code: "te", label: "తెలుగు", englishLabel: "Telugu", translated: true },
  { code: "fr", label: "Français", englishLabel: "French", translated: true },
  { code: "es", label: "Español", englishLabel: "Spanish", translated: true },
  { code: "de", label: "Deutsch", englishLabel: "German", translated: true },
  { code: "ja", label: "日本語", englishLabel: "Japanese", translated: true },
  { code: "zh", label: "中文", englishLabel: "Chinese (Simplified)", translated: true },
];

export const languageByCode = new Map(languages.map((language) => [language.code, language]));

/** Browser-language guess used on first visit. */
export function detectLanguage(): string {
  if (typeof navigator === "undefined") return "en";
  const candidates = [navigator.language, ...(navigator.languages ?? [])].filter(Boolean);
  for (const candidate of candidates) {
    const base = candidate.toLowerCase().split("-")[0];
    if (languageByCode.has(base)) return base;
  }
  return "en";
}
