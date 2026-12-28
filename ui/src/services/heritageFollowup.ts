import type { RagSource } from "./apiClient";

// Resolve only a complete follow-up after one unambiguous property.
// Never include earlier user text or retrieved passage content in the new question.
export function heritageFollowup(
  question: string,
  locale: string,
  sources: Pick<RagSource, "unescoId" | "siteName">[] = [],
): string {
  const first = sources[0];
  if (!first?.unescoId || !first.siteName ||
      sources.some(s => s.unescoId !== first.unescoId || s.siteName !== first.siteName)) return question;
  const name = first.siteName;
  const q = question.normalize("NFC").trim().replace(/[?.।!]+$/u, "").trim();
  const lang = locale.toLowerCase().split("-")[0];
  if (lang === "ta") {
    if (/^(அது|இது) எந்த நாட்டில் (உள்ளது|இருக்கிறது)$/u.test(q)) return name + " எந்த நாட்டில் உள்ளது?";
    if (/^(அதன்|இதன்) வரலாறு( என்ன)?$/u.test(q)) return name + " பற்றி சொல்லுங்கள்";
    if (/^(அதை|இதை) யார் கட்டியது$/u.test(q)) return name + " யார் கட்டியது?";
    if (/^(அது|இது) எப்போது கட்டப்பட்டது$/u.test(q)) return name + " எப்போது கட்டப்பட்டது?";
  }
  if (lang === "hi") {
    if (/^(यह|वह) किस देश में (है|स्थित है)$/u.test(q)) return name + " किस देश में है?";
    if (/^(इसका|उसका) इतिहास( क्या है| बताइए)?$/u.test(q)) return name + " का इतिहास बताइए";
    if (/^(इसे|उसे) किसने बनवाया$/u.test(q)) return name + " किसने बनवाया?";
    if (/^(इसका|उसका) निर्माण कब हुआ$/u.test(q)) return name + " का निर्माण कब हुआ?";
  }
  return question;
}
