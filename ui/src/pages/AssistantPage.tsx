import { firebaseLogin, hybridAssistant } from "@/services/pilot";
import { heritageFollowup } from "@/services/heritageFollowup";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/States";
import { useAppState } from "@/context/AppStateContext";
import { languages } from "@/i18n/languages";
import { travelRequest, type TravelResult } from "@/services/travelAssistant";
import { reviewSavedPlan, savedPlanQuestion, selectPassage, suggestGeneration, type Passage } from "@/services/heritagePassages";
import { findGuide, type VisitorGuide } from "@/services/visitorGuides";
import { heritageUrl, askAssistantStream, detectVoiceSupport, integrationStatus, probeRag } from "@/services/apiClient";
import type { AssistantMode, GroundingReport, RagHealth, RagSource } from "@/services/apiClient";
import {
  allSites,
  catalogueStats,
  matchesClass,
  searchSites,
  sitesInClass,
} from "@/services/heritageService";
import type { HeritageClass, HeritageSite } from "@/types/heritage";

/* ------------------------------------------------------------------ *
 * Conversation types
 * ------------------------------------------------------------------ */

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** true when the reply came from the local catalogue, not the RAG agent. */
  demo?: boolean;
  guide?: VisitorGuide;
  passage?: Passage;
  planReview?: boolean;
  travel?: TravelResult;
  retryLanguage?: string;
  error?: boolean;
  sites?: HeritageSite[];
  totalMatches?: number;
  citations?: { label: string; url: string }[];
  /** Present for live backend replies (generated answer or retrieval-only). */
  mode?: AssistantMode;
  sources?: RagSource[];
  grounding?: GroundingReport;
  latencyMs?: { retrieval: number; generation: number; total: number };
  /** True while SSE deltas are still arriving. */
  streaming?: boolean;
  /** The question that produced this answer (used for "matched because"). */
  question?: string;
}

let messageSequence = 0;

function nextMessageId(): string {
  messageSequence += 1;
  return `msg-${Date.now()}-${messageSequence}`;
}

const DEMO_NOTE = "Local catalogue results may omit recent changes. Check with the site before travelling.";

const SUGGESTED_QUESTIONS = [
  "Which Chola temples can I visit near Thanjavur?",
  "What is Bharatanatyam?",
  "Plan one day in Madurai",
  "Which sites are natural heritage?",
  "Tell me about Mahabalipuram",
  "What should I know before visiting a temple?",
  "Which living crafts are documented?",
];

/* ------------------------------------------------------------------ *
 * Browser speech types (not part of the standard TS DOM library)
 * ------------------------------------------------------------------ */

const speechLocales: Record<string, string> = { en: "en-IN", ta: "ta-IN", hi: "hi-IN" };
const withheldNotices: Record<string, string> = {
  ta: "பதிலை ஆதாரங்களுடன் சரிபார்க்க முடியவில்லை. மூலத் தகவல்களைப் படிக்கவும்.",
  hi: "स्रोतों से उत्तर की पुष्टि नहीं हो सकी। कृपया मूल जानकारी पढ़ें।",
};

interface BrowserRecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserRecognitionResultEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

function getRecognitionConstructor(): (new () => BrowserRecognition) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserRecognition;
    webkitSpeechRecognition?: new () => BrowserRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/* ------------------------------------------------------------------ *
 * Demo reply: an honest catalogue lookup
 * ------------------------------------------------------------------ */

const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "am", "be", "been", "being",
  "which", "what", "who", "whom", "whose", "when", "where", "why", "how",
  "can", "could", "should", "would", "will", "shall", "do", "does", "did",
  "tell", "me", "us", "about", "of", "for", "to", "in", "on", "at", "near",
  "nearby", "around", "from", "with", "without", "and", "or", "but", "if",
  "then", "than", "that", "this", "these", "those", "there", "their", "they",
  "them", "it", "its", "i", "we", "you", "your", "my", "our", "please",
  "plan", "planning", "itinerary", "visit", "visiting", "see", "sites", "site",
  "places", "place", "heritage", "give", "show", "find", "any", "some", "one",
  "day", "days", "trip", "tour", "travel", "know", "before", "after", "good",
  "best", "recommend", "suggest", "want", "like", "need", "help", "explain",
  "information", "info", "history", "historical", "important", "famous", "top",
  "must", "first", "time", "also", "more", "most", "other", "such", "just",
  "really", "currently", "today", "documented", "available", "connected",
  "opening", "open", "closed", "hours", "hour", "timing", "timings", "ticket",
  "tickets", "price", "prices", "cost", "costs", "crowd", "crowds", "weather",
  "transport", "dress",
]);

const INTENT_WORDS: Record<HeritageClass, string[]> = {
  tangible: [
    "tangible", "temple", "temples", "fort", "forts", "monument", "monuments",
    "palace", "palaces", "architecture", "archaeological", "cave", "caves",
    "sculpture", "ruins", "dynasty", "dynasties", "tomb", "tombs",
  ],
  intangible: [
    "intangible", "living", "tradition", "traditions", "dance", "music",
    "craft", "crafts", "festival", "festivals", "performance", "performances",
    "theatre", "theater", "martial", "art", "arts", "weaving", "painting",
    "ritual", "rituals",
  ],
  natural: [
    "natural", "nature", "wildlife", "forest", "forests", "marine", "sanctuary",
    "sanctuaries", "park", "parks", "coast", "coastal", "wetland", "wetlands",
    "birds", "tiger", "ecosystem", "landscape", "landscapes",
  ],
};

const CATEGORY_ONLY_WORDS: Record<HeritageClass, string[]> = {
  tangible: ["tangible", "heritage"],
  intangible: ["intangible", "living", "tradition", "traditions", "heritage"],
  natural: ["natural", "nature", "heritage"],
};

interface DemoReply {
  lead: string;
  sites: HeritageSite[];
  total: number;
}

function singularOf(word: string): string | null {
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : null;
}

function keywordsFor(question: string): string[] {
  const words = question
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));

  return Array.from(new Set(words)).slice(0, 8);
}

function compareTnFirst(a: HeritageSite, b: HeritageSite): number {
  const aTn = a.location.state === "Tamil Nadu" ? 0 : 1;
  const bTn = b.location.state === "Tamil Nadu" ? 0 : 1;
  return aTn - bTn || a.name.localeCompare(b.name);
}

/** One honest sentence about the limits of practical visitor data. */
function describeLimits(question: string): string | null {
  if (/\b(plan|planning|itinerary|one day|day trip|schedule)\b/i.test(question)) {
    return "I can't build a timed plan: routing, opening hours, transport and real-time data are not connected. I can only list catalogue entries related to your question.";
  }
  if (
    /\b(know|tips?|advice|dress|timings?|opening|closed|tickets?|prices?|costs?|crowd(?:s|ed)?|weather|transport|how do i get|travel options?)\b/i.test(
      question,
    )
  ) {
    return "I can't answer practical visitor questions — opening hours, tickets, dress codes, weather, crowd levels and transport are not connected or recorded in the catalogue. I can only point to related records.";
  }
  return null;
}

function buildLead(intro: string | null, total: number, shown: number): string {
  if (intro) {
    if (total === 1) return `${intro} The catalogue has one matching entry:`;
    if (shown < total) return `${intro} The catalogue has ${total} matching entries; here are the first ${shown}:`;
    return `${intro} The catalogue has ${total} matching entries:`;
  }
  if (total === 1) return "I found one matching entry in the local catalogue:";
  if (shown < total) return `I found ${total} matching entries in the local catalogue. Here are the first ${shown}:`;
  return `I found ${total} matching entries in the local catalogue:`;
}

function noMatchReply(question: string, intro: string | null): DemoReply {
  const trimmed = question.trim();
  const excerpt = trimmed.length > 90 ? `${trimmed.slice(0, 87)}…` : trimmed;
  const prefix = intro ? `${intro} ` : "";
  return {
    lead:
      `${prefix}I could not find a catalogue entry matching “${excerpt}”, and I won't invent an answer. ` +
      "Try a place, dynasty, site name or heritage class — for example “Chola temples near Thanjavur”, " +
      "“Bharatanatyam”, “Madurai” or “natural heritage”.",
    sites: [],
    total: 0,
  };
}

/**
 * Build a demo answer from the local catalogue.
 *
 * No language model is involved: this only ranks catalogue records that
 * contain the question's keywords. Every sentence about a place comes from a
 * record; practical visitor details are explicitly reported as missing.
 */
function buildDemoReply(question: string): DemoReply {
  const keywords = keywordsFor(question);
  const intro = describeLimits(question);

  const intentTokens = new Set<string>();
  for (const keyword of keywords) {
    intentTokens.add(keyword);
    const singular = singularOf(keyword);
    if (singular) intentTokens.add(singular);
  }

  const intents = (Object.keys(INTENT_WORDS) as HeritageClass[]).filter((category) =>
    INTENT_WORDS[category].some((word) => intentTokens.has(word)),
  );
  const intent = intents.length === 1 ? intents[0] : null;

  const categoryOnlyWords = intent ? CATEGORY_ONLY_WORDS[intent] : null;
  const categoryOnly =
    categoryOnlyWords !== null &&
    keywords.length > 0 &&
    keywords.every((keyword) => categoryOnlyWords.includes(keyword));

  // "Which sites are natural heritage?" is a class browse, not a keyword search.
  if (intent && categoryOnly) {
    const classSites = [...sitesInClass(intent)].sort(compareTnFirst);
    const sites = classSites.slice(0, 4);
    return { lead: buildLead(intro, classSites.length, sites.length), sites, total: classSites.length };
  }

  const ranked = new Map<string, { site: HeritageSite; score: number }>();

  for (const keyword of keywords) {
    const singular = singularOf(keyword);
    const forms = singular ? [keyword, singular] : [keyword];
    const matches = new Map<string, HeritageSite>();

    for (const form of forms) {
      for (const site of searchSites(allSites, form)) {
        matches.set(site.id, site);
      }
    }

    for (const site of matches.values()) {
      const name = site.name.toLowerCase();
      const subtype = site.subtype.toLowerCase();
      const tags = site.tags.map((tag) => tag.toLowerCase());
      const nameHit = forms.some((form) => name.includes(form));
      const subtypeHit = forms.some((form) => subtype.includes(form));
      const tagHit = forms.some((form) => tags.some((tag) => tag.includes(form)));
      const boost = (nameHit ? 4 : 0) + (subtypeHit ? 2 : 0) + (tagHit ? 1 : 0);
      const current = ranked.get(site.id);
      ranked.set(site.id, { site, score: (current?.score ?? 0) + 1 + boost });
    }
  }

  let candidates = [...ranked.values()];
  if (intent) {
    const intentCategory = intent;
    candidates = candidates.filter(({ site }) => matchesClass(site, intentCategory));
  }
  candidates.sort((a, b) => b.score - a.score || a.site.name.localeCompare(b.site.name));

  if (candidates.length === 0) return noMatchReply(question, intro);

  const sites = candidates.slice(0, 4).map(({ site }) => site);
  return { lead: buildLead(intro, candidates.length, sites.length), sites, total: candidates.length };
}

/* ------------------------------------------------------------------ *
 * Citation rendering
 * ------------------------------------------------------------------ */

/** Question words that actually occur in a passage — the honest "why". */
function matchedTerms(question: string | undefined, text: string): string[] {
  if (!question) return [];
  const haystack = text.toLowerCase();
  const seen = new Set<string>();
  const found: string[] = [];
  for (const raw of question.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length < 3 || STOPWORDS.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
    if (haystack.includes(raw)) {
      found.push(raw);
      if (found.length === 3) break;
    }
  }
  return found;
}

const unescoUrl = heritageUrl;

/** Answer text with `[Source N]` tokens turned into buttons that jump to the card. */
function AnswerText({
  text,
  streaming,
  onCite,
}: {
  text: string;
  streaming?: boolean;
  onCite: (rank: number) => void;
}) {
  const parts = text.split(/(\[Source \d+\])/g);
  return (
    <p className="whitespace-pre-wrap break-words">
      {parts.map((part, index) => {
        const match = /^\[Source (\d+)\]$/.exec(part);
        if (!match) return <span key={index}>{part}</span>;
        const rank = Number(match[1]);
        return (
          <button
            key={index}
            type="button"
            onClick={() => onCite(rank)}
            title={`Jump to source ${rank}`}
            className="mx-0.5 rounded border border-bronze/40 bg-sandstone/60 px-1 align-baseline text-[0.6875rem] font-semibold text-maroon transition-colors hover:bg-sandstone"
          >
            [{rank}]
          </button>
        );
      })}
      {streaming && (
        <span className="ml-0.5 inline-block h-3 w-[2px] animate-pulse bg-bronze align-middle" aria-hidden="true" />
      )}
    </p>
  );
}

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

export default function AssistantPage() {
  const { language, voiceReplies, setVoiceReplies, itineraries } = useAppState();

  const [conversationOverride, setChatLanguage] = useState<string>();
  const chatLanguage = conversationOverride ?? language;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const [voiceSupport] = useState(() => detectVoiceSupport());
  const [status] = useState(() => integrationStatus());

  const [assistantMode, setAssistantMode] = useState<AssistantMode>("ai");
  const [health, setHealth] = useState<RagHealth | null>();
  const [activeSource, setActiveSource] = useState<string | null>(null);

  const recognitionRef = useRef<BrowserRecognition | null>(null);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  const ragConnected = status.rag === "ready";
  const voiceConnected = status.voice === "ready";

  // Keep the newest message in view without scrolling the whole page.
  useEffect(() => {
    const node = messagesRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, pending]);

  // Refresh readiness after outages without overlapping probes.
  useEffect(() => {
    if (hybridAssistant || status.rag !== "ready") return;
    let timer: number;
    let controller: AbortController;
    let cancelled = false;
    async function refresh() {
      controller = new AbortController();
      timer = window.setTimeout(() => controller.abort(), 10000);
      const result = await probeRag(controller.signal);
      window.clearTimeout(timer);
      if (cancelled) return;
      setHealth(result);
      timer = window.setTimeout(refresh, 30000);
    }
    void refresh();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [status.rag]);

  const playbackEnabled = useRef(false);
  useEffect(() => {
    playbackEnabled.current = voiceReplies && voiceSupport.synthesis;
    return () => {
      playbackEnabled.current = false;
      if (voiceSupport.synthesis) window.speechSynthesis.cancel();
    };
  }, [voiceReplies, voiceSupport.synthesis]);

  const discardRecognition = () => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    active?.abort();
  };

  useEffect(() => () => {
    controllerRef.current?.abort();
    discardRecognition();
  }, []);

  const playReply = (text: string, lang: string) => {
    if (!playbackEnabled.current || !text) return;
    const failed = () => setVoiceNotice("Voice playback failed. You can read the answer above.");
    try {
      const locale = speechLocales[lang] ?? lang;
      const voices = window.speechSynthesis.getVoices();
      const voice = voices.find(v => v.lang.toLowerCase() === locale.toLowerCase()) ??
        voices.find(v => v.lang.toLowerCase().split(/[-_]/)[0] === lang);
      if (!voice && voices.length) {
        setVoiceNotice("No matching browser voice is available. You can read the answer above.");
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text.replace(/\[Source\s+\d+\]/g, "").trim());
      utterance.lang = voice?.lang ?? locale;
      if (voice) utterance.voice = voice;
      utterance.onerror = ({ error }) => {
        if (error !== "canceled" && error !== "interrupted") failed();
      };
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    } catch {
      failed();
    }
  };

  const speak = (message: ChatMessage) => {
    const parts = [message.text, ...(message.sites ?? []).map((site) => site.name)];
    if (message.demo && !message.passage) parts.push(DEMO_NOTE);
    playReply(parts.filter(Boolean).join(". "), message.demo ? "en" : chatLanguage);
  };

  const localReply = (id: string, question: string, mode: AssistantMode, retryLanguage?: string): ChatMessage => {
    if (mode === "retrieval") {
      const passage = selectPassage(question);
      return { id, role: "assistant", question, mode, passage, text: passage.text, retryLanguage, demo: true };
    }
    const result = buildDemoReply(question);
    return {
      id, question, mode, retryLanguage, role: "assistant", demo: true,
      text: (retryLanguage ? "The live assistant is unavailable. " : "") + result.lead,
      sites: result.sites, totalMatches: result.total,
    };
  };

  const sendStreaming = async (question: string, assistantId: string, mode: AssistantMode, locale: string) => {
    const patch = (updater: (m: ChatMessage) => ChatMessage) =>
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? updater(m) : m)));
    const fallback = (reason = "") => {
      if (!hybridAssistant) return patch(() => localReply(assistantId, question, mode, locale));
      const code = reason.split(":")[0];
      if (["rate_limited","daily_limit","global_limit","budget_limit","access_unavailable"].includes(code)) {
        const text = code === "budget_limit" || code === "global_limit" ? "AI usage is limited for this service. Try Passages only."
          : code === "daily_limit" ? "Daily AI limit reached. Try Passages only or return after midnight UTC."
          : code === "rate_limited" ? "Too many requests. Wait a minute and try again."
          : "Access checks are temporarily unavailable. Please retry later.";
        return patch(() => ({id:assistantId, role:"assistant", mode, question, error:true, text, retryLanguage:locale}));
      }
      const denied = ["unauthorized","http_401","http_403"].includes(code);
      const insufficient = ["insufficient_evidence","withheld"].includes(code);
      if (mode === "retrieval" && !denied && !insufficient)
        return patch(() => localReply(assistantId, question, mode, locale));
      const text = denied ? "Your access has expired. Reload and sign in again."
        : insufficient ? "I couldn't verify an answer. Try the full heritage site name or choose Passages only."
        : code === "access_denied" ? "AI access is limited. Try Passages only or contact support."
        : "Generated answers are unavailable. Try Passages only, retry later or contact support.";
      patch(() => ({ id:assistantId, role:"assistant", mode, question, error:true, text,
        retryLanguage:denied || insufficient ? undefined : locale }));
    };

    const controller = new AbortController();
    controllerRef.current = controller;
    let streamed = "";
    let timedOut = false;
    let timer: number;
    const resetTimeout = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, hybridAssistant ? 55000 : 45000);
    };
    resetTimeout();

    try {
      const reply = await askAssistantStream(question, locale, {
        mode,
        signal: controller.signal,
        handlers: {
          onActivity: resetTimeout,
          onSources: (sources, citations) => {
            if (mode === "ai") patch((m) => ({ ...m, sources, citations }));
          },
          onDelta: (text) => {
            streamed += text;
            patch((m) => ({ ...m, text: m.text + text }));
          },
          onGrounding: (grounding) => patch((m) => ({ ...m, grounding })),
        },
      });

      if (timedOut) return fallback();
      const aborted = (reply.detail ?? "").startsWith("aborted");
      if (aborted) {
        patch((m) => ({
          ...m,
          streaming: false,
          text: m.text ? `${m.text}\n\n[stopped]` : "Generation stopped before any text arrived.",
        }));
        return;
      }

      if (reply.origin === "error") {
        if (/^(?:too_large|http_413|invalid_|question_too_long|http_4(?:00|22))/.test(reply.detail ?? "")) {
          patch((m) => ({ ...m, streaming: false, error: true, text: "Please shorten or rephrase your question." }));
        } else {
          fallback(reply.detail);
        }
        return;
      }

      if (reply.origin === "retrieval") {
        if (hybridAssistant && reply.sources.length) {
          const first = reply.sources[0];
          const text = first.text + " [" + first.rank + "]";
          patch(m => ({ ...m, streaming:false, text, sources:reply.sources, citations:reply.citations }));
          playReply(first.text, "en");
          return;
        }
        const passage = selectPassage(question, reply.sources);
        patch((m) => ({ ...m, streaming: false, passage, text: passage.text }));
        playReply(passage.text, "en");
        return;
      }

      const spoken = (reply.grounding?.withheld && withheldNotices[locale]) || reply.answer || streamed;
      patch((m) => ({
        ...m,
        streaming: false,
        text: spoken || m.text,
        sources: reply.sources.length ? reply.sources : m.sources,
        citations: reply.citations.length ? reply.citations : m.citations,
        grounding: reply.grounding ?? m.grounding,
        latencyMs: reply.latencyMs,
      }));

      playReply(spoken, reply.grounding?.status === "extractive" ? "en" : locale);
    } catch {
      if (!controller.signal.aborted || timedOut) fallback();
      else patch((m) => ({ ...m, streaming: false, text: "Generation stopped." }));
    } finally {
      window.clearTimeout(timer!);
      controllerRef.current = null;
    }
  };

  const stopGeneration = () => {
    controllerRef.current?.abort();
  };

  const jumpToSource = (messageId: string, rank: number) => {
    const id = `source-${messageId}-${rank}`;
    setActiveSource(id);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const send = async (raw: string, retry?: ChatMessage) => {
    const original = raw.trim();
    if (!original || inFlightRef.current) return;
    const previous = messages[messages.length - 1];
    const question = retry || previous?.role !== "assistant" || previous.error || previous.grounding?.withheld
      ? original : heritageFollowup(original, chatLanguage, previous.sources);

    const mode = retry?.mode ?? assistantMode;
    const locale = retry?.retryLanguage ?? chatLanguage;
    const id = retry?.id ?? nextMessageId();
    const saved = savedPlanQuestion(question);
    const guide = mode === "ai" ? findGuide(question, locale) : undefined;
    const travel = !saved && !guide && travelRequest(question, locale, mode === "retrieval");
    const offline = !ragConnected || (!hybridAssistant && !retry && (health === null || health?.embedAvailable === false));
    const redirect = saved && mode === "retrieval" ? suggestGeneration(question) : undefined;
    const message: ChatMessage = redirect
      ? { id, question, mode, role: "assistant", passage: redirect, text: redirect.text }
      : saved
      ? { id, question, mode, role: "assistant", planReview: true, text: reviewSavedPlan(itineraries) }
      : guide
      ? { id, role: "assistant", text: guide.text, guide }
      : offline && !travel
        ? localReply(id, question, mode, ragConnected ? locale : undefined)
        : { id, role: "assistant", text: "", streaming: true, mode, question };

    if (!retry) {
      discardRecognition();
      setListening(false);
      setInput("");
      setVoiceNotice(null);
      const user: ChatMessage = { id: nextMessageId(), role: "user", text: original };
      setMessages((prev) => [...prev, user, message]);
    } else {
      setMessages((prev) => prev.map((item) => item.id === id ? message : item));
    }
    if (!message.streaming) {
      speak(message);
      return;
    }
    inFlightRef.current = true;
    setPending(true);
    try {
      if (travel) {
        const data = await travel;
        const redirect = mode === "retrieval" && !data.pois.length && data.sites.length < 2
          ? suggestGeneration(question) : undefined;
        const reply: ChatMessage = redirect
          ? { id, question, role: "assistant", mode, passage: redirect, text: data.text + " Try Generated answer for more help." }
          : { id, role: "assistant", mode, text: data.text, sites: data.sites, travel: data };
        setMessages(prev => prev.map(item => item.id === id ? reply : item));
        speak(reply);
        return;
      }
      await sendStreaming(question, id, mode, locale);
      if (retry && !hybridAssistant) void probeRag().then(setHealth);
    } finally {
      inFlightRef.current = false;
      setPending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(input);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(input);
    }
  };

  const startListening = () => {
    if (pending) return;

    if (listening) {
      recognitionRef.current?.stop();
      return;
    }

    if (!voiceSupport.recognition) {
      setVoiceNotice(`${voiceSupport.detail} You can type your question instead.`);
      return;
    }

    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      setVoiceNotice(
        "This browser exposes no usable speech recognition constructor. HTA's voice service is not connected; please type instead.",
      );
      return;
    }

    let recognition: BrowserRecognition;
    try {
      recognition = new Recognition();
    } catch {
      setVoiceNotice("Browser speech is unavailable. Please type your question.");
      return;
    }
    if (voiceSupport.synthesis) window.speechSynthesis.cancel();
    recognition.lang = speechLocales[chatLanguage] ?? chatLanguage;
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (!transcript) return;
      setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      setVoiceNotice(
        "Browser speech transcribed your words into the text box. This is your browser's speech feature, not the HTA voice service — review the text before sending.",
      );
    };

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
      setVoiceNotice(
        `Browser speech stopped (${event.error ?? "unknown error"}). HTA's voice service is not connected; please type instead.`,
      );
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      setVoiceNotice("Listening stopped. Review the text before sending.");
      setListening(false);
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      setListening(true);
      setVoiceNotice(
        "Listening. Your browser may process audio online. Review the transcript before sending.",
      );
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setVoiceNotice(
        "The browser would not start speech recognition. HTA's voice service is not connected; please type instead.",
      );
    }
  };

  const clearConversation = () => {
    if (pending) return;
    discardRecognition();
    setListening(false);
    setMessages([]);
    setVoiceNotice(null);
    if (voiceSupport.synthesis) window.speechSynthesis.cancel();
  };

  const toggleVoiceReplies = () => {
    setVoiceReplies(!voiceReplies);
  };

  return (
    <>
      {/* ---------------- Heading and status ---------------- */}
      <section className="border-b border-line/70 bg-parchment/40">
        <div className="container-h py-10 sm:py-12">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="gold" icon="spark">
              Ask the assistant
            </Badge>
            {hybridAssistant && !firebaseLogin && <button className="text-sm underline" onClick={() => window.location.reload()}>Sign out</button>}
            <Badge tone={hybridAssistant ? "neutral" : health?.status === "ok" ? "verified" : "demo"} icon={health?.status === "ok" ? "check" : "info"}>
              {hybridAssistant ? "Hybrid assistant" : ragConnected
                ? health
                  ? !health.embedAvailable
                    ? "RAG unavailable · embedding model offline"
                    : health.chatAvailable
                    ? `Live RAG · ${health.chatModel ?? "chat model"}`
                    : "Live RAG · retrieval only"
                  : health === undefined ? "Checking RAG" : "Offline · local catalogue"
                : "Local catalogue"}
            </Badge>
          </div>

          <h1 className="mt-4 max-w-3xl text-balance font-display text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.02em] text-ink sm:text-[2.6rem]">
            Heritage assistant
          </h1>
          <p className="lede mt-3 max-w-3xl">
            Ask about a place, a dynasty, a living tradition or a heritage class.{" "}
            Try a question about Bharatanatyam or temple etiquette, or search for a heritage site.
          </p>

          <div className="mt-5 flex flex-wrap gap-2">
            <Badge tone="neutral" icon="book">
              {catalogueStats.total} catalogue records
            </Badge>
            <Badge tone="neutral" icon={ragConnected ? "check" : "wifiOff"}>
              RAG history agent:{" "}
              {hybridAssistant ? "automatic routing" : ragConnected ? (health ? (health.status === "ok" ? "live" : "degraded") : health === undefined ? "checking" : "offline") : "not connected"}
            </Badge>
            <Badge tone="neutral" icon="mic">
              HTA voice service: {voiceConnected ? "connected" : "not connected"}
            </Badge>
          </div>

          <div className="mt-5 max-w-3xl">
            <Notice tone="info" icon="info" title="How this page answers">
              English trip questions can use catalogue distances and nearby OpenStreetMap places. Try “Distance and POI from Mahabalipuram to Thanjavur” or “Plan one day in Mahabalipuram”.
              Passages only shows source text and recorded facts. Generated answer uses the AI service
              when available. {hybridAssistant ? "If AI is unavailable, choose Passages only to read UNESCO records." : "If the service is unavailable, HTA searches the local catalogue."}
            </Notice>
          </div>
        </div>
      </section>

      <section className="container-h py-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
          {/* ---------------- Conversation ---------------- */}
          <div className="surface flex min-w-0 flex-col overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-maroon/10 text-maroon">
                  <Icon name="spark" size={16} />
                </span>
                <h2 className="font-display text-lg font-semibold text-ink">Conversation</h2>
              </div>
              <Button
                variant="ghost"
                size="sm"
                iconLeft="close"
                onClick={clearConversation}
                disabled={pending || messages.length === 0}
              >
                Clear conversation
              </Button>
            </div>

            <div
              ref={messagesRef}
              className="h-[24rem] overflow-y-auto px-4 py-4 sm:h-[27rem] lg:h-[30rem]"
              role="log"
              aria-live="polite"
              aria-label="Conversation with the heritage assistant"
            >
              {messages.length === 0 && !pending ? (
                <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-sandstone/60 text-bronze">
                    <Icon name="spark" size={22} />
                  </span>
                  <p className="mt-3 font-display text-lg font-semibold text-ink">
                    Ask about heritage around the world
                  </p>
                  <p className="mt-1 max-w-sm text-[0.8125rem] leading-relaxed text-ink-soft">
                    {ragConnected
                      ? "Ask about a place, dynasty, tradition or heritage class. Answers are retrieved from the UNESCO corpus first, then generated and grounded against those passages."
                      : "Try a place, dynasty, living tradition or heritage class. Search the local catalogue or read a saved visitor guide."}
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {messages.map((message) => {
                    const isUser = message.role === "user";
                    return (
                      <div
                        key={message.id}
                        className={`flex gap-2.5 ${isUser ? "justify-end" : "justify-start"}`}
                      >
                        {!isUser && (
                          <span
                            className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-sandstone/70 text-bronze"
                            aria-hidden="true"
                          >
                            <Icon name="spark" size={15} />
                          </span>
                        )}
                        <div
                          className={`max-w-[88%] rounded-xl2 border px-4 py-3 text-[0.8125rem] leading-relaxed sm:max-w-[82%] ${
                            isUser
                              ? "border-maroon bg-maroon text-ivory"
                              : "border-line/80 bg-ivory text-ink shadow-card"
                          }`}
                        >
                          {!isUser && (
                            <div className="mb-1.5 flex flex-wrap items-center gap-2">
                              <Badge
                                tone={message.error || message.guide || message.travel || message.passage || message.planReview || message.grounding?.withheld ? "neutral" : message.demo ? "demo" : "verified"}
                                icon={message.error ? "alert" : message.demo || message.guide || message.travel || message.passage || message.planReview || message.grounding?.withheld ? "info" : "check"}
                              >
                                {message.error
                                  ? "Not completed"
                                  : message.streaming
                                    ? "Answering…"
                                    : message.planReview ? "Saved itinerary review"
                                    : message.passage ? message.passage.label
                                    : message.grounding?.withheld ? "Answer withheld"
                                    : message.demo
                                      ? "Local catalogue"
                                      : message.travel ? (message.mode === "retrieval" ? "Location evidence" : "Trip information")
                                      : message.guide ? "Visitor guide" : message.mode === "retrieval"
                                        ? "Retrieval only"
                                        : "Answer"}
                              </Badge>
                              {typeof message.totalMatches === "number" && message.totalMatches > 0 && (
                                <span className="text-[0.6875rem] text-ink-soft">
                                  {message.totalMatches} catalogue {message.totalMatches === 1 ? "match" : "matches"}
                                </span>
                              )}
                            </div>
                          )}

                          {message.passage?.site && (
                            <h3 className="mb-2 font-semibold">{message.passage.site.name}</h3>
                          )}
                          <AnswerText
                            text={message.text}
                            streaming={message.streaming}
                            onCite={(rank) => jumpToSource(message.id, rank)}
                          />

                          {message.passage?.site && (
                            <div className="mt-3 flex flex-wrap gap-3 text-xs font-semibold text-forest underline">
                              <Link to={`/site/${message.passage.site.id}`}>View heritage record</Link>
                              {message.passage.site.sources.filter(source => !/photograph credit/i.test(source.label)).slice(-1).map(source => (
                                <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer">{source.label} ↗</a>
                              ))}
                            </div>
                          )}
                          {message.passage?.suggestAI && message.question && (
                            <Button type="button" variant="secondary" size="md" className="mt-3" disabled={pending}
                              onClick={() => {
                                setAssistantMode("ai");
                                void send(message.question!, { ...message, mode: "ai" });
                              }}>
                              Use Generated answer
                            </Button>
                          )}
                          {message.planReview && <Link to="/planner" className="mt-3 block text-xs font-semibold text-forest underline">Open Planner</Link>}
                          {message.sites && message.sites.length > 0 && (
                            <div className="mt-3">
                              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                                Catalogue citations
                              </p>
                              <ol className="mt-1.5 space-y-2">
                                {message.sites.map((site) => (
                                  <li
                                    key={site.id}
                                    className="rounded-xl border border-line/70 bg-parchment/45 p-2.5"
                                  >
                                    <Link
                                      to={`/site/${site.id}`}
                                      className="text-[0.8125rem] font-semibold text-maroon underline-offset-4 hover:underline"
                                    >
                                      {site.name}
                                    </Link>
                                    <p className="mt-0.5 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-bronze">
                                      {site.subtype} &middot;{" "}
                                      {site.location.district || site.location.state || site.location.country}
                                    </p>
                                    <p className="mt-1 line-clamp-2 text-[0.75rem] leading-relaxed text-ink-soft">
                                      {site.summary}
                                    </p>
                                  </li>
                                ))}
                              </ol>
                            </div>
                          )}

                          {message.grounding && (
                            <div className="mt-3 border-t border-line/70 pt-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge
                                  tone={message.grounding.grounded ? "verified" : "demo"}
                                  icon={message.grounding.grounded ? "check" : "alert"}
                                >
                                  {message.grounding.status === "extractive" ? "AI-selected UNESCO excerpts · original language" : message.grounding.grounded
                                    ? "Grounding checks passed"
                                    : `Grounding: ${message.grounding.status}`}
                                </Badge>
                                <span className="text-[0.6875rem] text-ink-soft">
                                  coverage {(message.grounding.coverage * 100).toFixed(0)}% &middot; entity
                                  support {(message.grounding.entitySupport * 100).toFixed(0)}%
                                </span>
                              </div>
                              {message.grounding.flags.length > 0 && (
                                <p className="mt-1 text-[0.6875rem] text-ink-soft">
                                  Flags: {message.grounding.flags.join(", ")}
                                </p>
                              )}
                              <p className="mt-1 text-[0.6875rem] leading-relaxed text-ink-soft">
                                Deterministic lexical checks — they catch unsupported numbers, unknown names and
                                missing citations, but they are not proof of factual correctness.
                              </p>
                            </div>
                          )}

                          {message.sources && message.sources.length > 0 && (
                            <details open className="mt-3 border-t border-line/70 pt-2">
                              <summary className="cursor-pointer text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                                Sources ({message.sources.length})
                              </summary>
                              <ol className="mt-1.5 space-y-2">
                                {message.sources.map((source) => {
                                  const id = `source-${message.id}-${source.rank}`;
                                  const terms = matchedTerms(message.question, source.text);
                                  const url = unescoUrl(source);
                                  const active = activeSource === id;
                                  return (
                                    <li
                                      key={source.chunkId}
                                      id={id}
                                      className={`rounded-xl border p-2.5 transition-colors ${
                                        active
                                          ? "border-bronze bg-sandstone/70 ring-2 ring-bronze/30"
                                          : "border-line/70 bg-parchment/45"
                                      }`}
                                    >
                                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                                        <span className="text-[0.75rem] font-semibold text-ink">
                                          [{source.rank}] {source.siteName ?? "UNESCO record"}
                                        </span>
                                        <span className="text-[0.6875rem] text-ink-soft">
                                          {source.score.toFixed(3)} relevance
                                        </span>
                                      </div>

                                      <div className="mt-1 flex flex-wrap items-center gap-1">
                                        {source.country && (
                                          <span className="rounded-full border border-line bg-ivory px-2 py-0.5 text-[0.625rem] text-ink-soft">
                                            {source.country}
                                          </span>
                                        )}
                                        {source.category && (
                                          <span className="rounded-full border border-line bg-ivory px-2 py-0.5 text-[0.625rem] text-ink-soft">
                                            {source.category}
                                          </span>
                                        )}
                                        {url && (
                                          <a
                                            href={url}
                                            target="_blank"
                                            rel="noreferrer noopener"
                                            className="rounded-full border border-bronze/40 bg-sandstone/50 px-2 py-0.5 text-[0.625rem] font-medium text-maroon underline-offset-2 hover:underline"
                                          >
                                            UNESCO ↗
                                          </a>
                                        )}
                                      </div>

                                      {terms.length > 0 && (
                                        <p className="mt-1 text-[0.625rem] text-bronze">
                                          matched because the passage contains: {terms.join(", ")}
                                        </p>
                                      )}

                                      <p className="mt-1 line-clamp-3 text-[0.75rem] leading-relaxed text-ink-soft">
                                        {source.text}
                                      </p>
                                    </li>
                                  );
                                })}
                              </ol>
                              <p className="mt-1.5 text-[0.625rem] text-ink-soft">
                                Scores are technical relevance (cosine similarity), not confidence percentages.
                              </p>
                            </details>
                          )}

                          {message.latencyMs && message.latencyMs.total > 0 && (
                            <p className="mt-2 text-[0.625rem] text-ink-soft">
                              {!hybridAssistant && <>retrieval {message.latencyMs.retrieval} ms &middot; generation{" "}
                              {message.latencyMs.generation} ms &middot; </>}total {message.latencyMs.total} ms
                            </p>
                          )}

                          {message.travel && (
                            <div className="mt-3 space-y-2 text-xs text-ink-muted">
                              {message.travel.pois.map(p => (
                                <a key={p.osm_id} className="block font-semibold text-forest underline"
                                  href={`https://www.openstreetmap.org/node/${p.osm_id}`} target="_blank" rel="noopener noreferrer">
                                  {p.name} · OpenStreetMap ↗
                                </a>
                              ))}
                              {message.travel.notices.map(note => <p key={note}>{note}</p>)}
                            </div>
                          )}
                          {message.guide && (
                            <a href={message.guide.url} target="_blank" rel="noopener noreferrer"
                              className="mt-3 block text-xs font-semibold text-forest underline">
                              {message.guide.label}
                            </a>
                          )}
                          {message.retryLanguage && message.question && (
                            <div className="mt-3">
                              <Button type="button" variant="secondary" size="md" disabled={pending}
                                onClick={() => void send(message.question!, message)}>
                                {message.mode === "retrieval" ? "Retry passages" : "Retry live answer"}
                              </Button>
                            </div>
                          )}
                          {message.demo && !message.passage && (
                            <p className="mt-3 border-t border-line/70 pt-2 text-[0.6875rem] leading-relaxed text-ink-soft">
                              {DEMO_NOTE}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {pending && (
                    <div className="flex justify-start gap-2.5" role="status">
                      <span
                        className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-sandstone/70 text-bronze"
                        aria-hidden="true"
                      >
                        <Icon name="spark" size={15} />
                      </span>
                      <div className="flex items-center gap-2 rounded-xl2 border border-line/80 bg-ivory px-4 py-3 text-[0.8125rem] text-ink-soft shadow-card">
                        <span
                          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-bronze/30 border-t-terracotta"
                          aria-hidden="true"
                        />
                        {ragConnected
                          ? assistantMode === "ai"
                            ? "Retrieving passages, then generating a grounded answer — on CPU this can take a minute or more…"
                            : "Retrieving passages…"
                          : "Searching the local catalogue…"}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Suggested questions */}
            <div className="border-t border-line/80 bg-parchment/30 px-4 py-3">
              <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                Suggested questions
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {SUGGESTED_QUESTIONS.map((question) => (
                  <button
                    key={question}
                    type="button"
                    onClick={() => void send(question)}
                    disabled={pending}
                    className="rounded-full border border-line bg-ivory/80 px-3 py-1.5 text-left text-[0.71875rem] font-medium leading-snug text-ink-soft transition-colors hover:border-bronze/50 hover:text-maroon disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {question}
                  </button>
                ))}
              </div>
            </div>

            {/* Composer */}
            <div className="border-t border-line/80 p-3 sm:p-4">
              <form onSubmit={handleSubmit}>
                <label
                  htmlFor="assistant-question"
                  className="block text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze"
                >
                  Your question
                </label>
                <textarea
                  id="assistant-question"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={2}
                  placeholder="Ask about a place, dynasty, tradition or heritage class…"
                  aria-describedby="assistant-input-help"
                  className="mt-1.5 w-full resize-y rounded-xl border border-line bg-ivory px-3 py-2.5 text-sm text-ink shadow-card placeholder:text-ink-soft/70 focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2"
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant={listening ? "primary" : "secondary"}
                      size="sm"
                      iconLeft="mic"
                      onClick={startListening}
                      aria-pressed={listening}
                      disabled={pending}
                    >
                      {listening ? "Stop listening" : "Speak"}
                    </Button>
                    <span className="text-[0.6875rem] text-ink-soft">
                      {voiceSupport.recognition ? "Your browser may process audio online" : "Browser speech unavailable"}
                    </span>
                  </div>
                  {pending && ragConnected && (
                    <Button type="button" variant="secondary" size="md" iconLeft="close" onClick={stopGeneration}>
                      Stop
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="md"
                    iconRight="send"
                    disabled={pending || input.trim().length === 0}
                  >
                    {pending ? "Generating…" : "Send"}
                  </Button>
                </div>

                <p id="assistant-input-help" className="mt-1.5 text-[0.6875rem] leading-relaxed text-ink-soft">
                  Enter sends; Shift+Enter adds a line. HTA&rsquo;s voice service is not connected.
                </p>

                <div className="mt-2" role="status" aria-live="polite">
                  {voiceNotice && (
                    <Notice tone="info" icon="mic">
                      {voiceNotice}
                    </Notice>
                  )}
                </div>
              </form>
            </div>
          </div>

          {/* ---------------- Settings and honesty ---------------- */}
          <aside className="min-w-0 space-y-5 lg:sticky lg:top-24">
            <div className="surface p-5">
              <h2 className="font-display text-lg font-semibold text-ink">Conversation settings</h2>

              <div className="mt-4">
                <label
                  htmlFor="assistant-language"
                  className="block text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze"
                >
                  Conversation language
                </label>
                <div className="relative mt-1.5">
                  <select
                    id="assistant-language"
                    value={chatLanguage}
                    disabled={pending}
                    onChange={(event) => {
                      discardRecognition();
                      setListening(false);
                      setVoiceNotice(null);
                      if (voiceSupport.synthesis) window.speechSynthesis.cancel();
                      setChatLanguage(event.target.value);
                    }}
                    className="h-11 w-full appearance-none rounded-xl border border-line bg-ivory px-3 pr-9 text-sm text-ink shadow-card focus:border-bronze/70 focus:outline-none focus-visible:outline-offset-2"
                  >
                    {languages.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.label === option.englishLabel
                          ? option.label
                          : `${option.label} — ${option.englishLabel}`}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-bronze">
                    <Icon name="chevronDown" size={16} />
                  </span>
                </div>
                <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-ink-soft">
                  Sent with every question. Catalogue records are English-only in this prototype, so replies stay in
                  English; this selector does not change the site&rsquo;s interface language.
                </p>
              </div>

              <div className="mt-5 border-t border-line/70 pt-4">
                <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze">
                  Answer mode
                </p>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAssistantMode("ai")}
                    aria-pressed={assistantMode === "ai"}
                    disabled={!ragConnected || pending}
                    className={`rounded-xl border px-2.5 py-2 text-[0.71875rem] font-medium leading-snug transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      assistantMode === "ai"
                        ? "border-maroon bg-maroon text-ivory"
                        : "border-line bg-ivory/80 text-ink-soft hover:border-bronze/50 hover:text-maroon"
                    }`}
                  >
                    Generated answer
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssistantMode("retrieval")}
                    aria-pressed={assistantMode === "retrieval"}
                    disabled={!ragConnected || pending}
                    className={`rounded-xl border px-2.5 py-2 text-[0.71875rem] font-medium leading-snug transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      assistantMode === "retrieval"
                        ? "border-maroon bg-maroon text-ivory"
                        : "border-line bg-ivory/80 text-ink-soft hover:border-bronze/50 hover:text-maroon"
                    }`}
                  >
                    Passages only
                  </button>
                </div>
                <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-ink-soft">
                  {ragConnected
                    ? "Passages only shows a matching heritage description or a direct fact without generating text. Use Generated answer for broader questions or a review of your most recent saved itinerary."
                    : "Available once a backend is configured (VITE_HTA_API_URL)."}
                </p>
              </div>

              <div className="mt-5 border-t border-line/70 pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p id="voice-replies-label" className="text-sm font-medium text-ink">
                      Speak replies
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-ink-soft">
                      {!voiceSupport.synthesis ? "Browser playback unavailable" : voiceReplies ? "On — browser voice" : "Off"}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!voiceSupport.synthesis}
                    aria-checked={voiceSupport.synthesis && voiceReplies}
                    aria-labelledby="voice-replies-label"
                    onClick={toggleVoiceReplies}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border px-1 transition-colors ${
                      voiceReplies ? "border-forest/40 bg-forest" : "border-line bg-sandstone-deep"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`block h-4 w-4 rounded-full bg-ivory shadow transition-transform ${
                        voiceReplies ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
                <p className="mt-2 text-[0.6875rem] leading-relaxed text-ink-soft">
                  Voice generation (TTS) is not connected in this prototype. When on, replies are read with your
                  browser&rsquo;s built-in voice
                  {voiceSupport.synthesis ? "" : " — this browser does not appear to provide one"}. That is the
                  browser, not the HTA voice service.
                </p>
              </div>

              <div className="mt-5 border-t border-line/70 pt-4">
                <p className="text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-bronze">Microphone</p>
                <p className="mt-1.5 text-[0.75rem] leading-relaxed text-ink-soft">
                  {voiceSupport.recognition
                    ? "Your browser may use an online service for speech recognition. HTA receives the transcript when you send it."
                    : "Live speech recognition is not available in this browser, and the HTA voice service is not connected. Please type instead."}
                </p>
                <p className="mt-1.5 text-[0.6875rem] leading-relaxed text-ink-soft">
                  Browser support detected: recognition {voiceSupport.recognition ? "available" : "not available"} ·
                  speech synthesis {voiceSupport.synthesis ? "available" : "not available"}.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-bronze/25 bg-sandstone/45 p-5">
              <p className="eyebrow">Honesty note</p>
              <h2 className="mt-1 font-display text-lg font-semibold text-ink">What is and isn&rsquo;t connected</h2>
              <ul className="mt-2 space-y-2 text-[0.75rem] leading-relaxed text-ink-soft">
                <li>
                  <span className="font-semibold text-ink">Working:</span>{" "}
                  {ragConnected
                    ? "UNESCO retrieval and grounded answers from the HTA RAG service, heritage descriptions and recorded facts, citations to UNESCO records, conversation language selection and saved places."
                    : "keyword lookup in the local catalogue, citations to site records, conversation language selection and saved places."}
                </li>
                <li>
                  <span className="font-semibold text-ink">Not connected:</span>{" "}
                  {ragConnected
                    ? "the HTA voice service, weather, crowds, opening hours, prices, transport and routing."
                    : "the RAG history agent, HTA voice service, weather, crowds, opening hours, prices, transport and routing."}{" "}
                  Those are never invented on this page.
                </li>
                <li>
                  <span className="font-semibold text-ink">Voice:</span> browser speech only, where the browser
                  provides it. It is not the HTA voice service.
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
