export const SPEECH_LANGUAGES = [
  { code: "en-IN", label: "English (IN)" },
  { code: "hi-IN", label: "Hindi (IN)" },
  { code: "te-IN", label: "Telugu (IN)" },
] as const;

export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number]["code"];

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function createSpeechRecognition(
  lang: SpeechLanguage,
): BrowserSpeechRecognition | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.interimResults = false;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  return recognition;
}

export function isSpeechSynthesisSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "speechSynthesis" in window &&
    typeof window.speechSynthesis?.speak === "function" &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

const UUID_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const SHORT_ORDER_ID_REGEX = /#[0-9a-f]{6,12}\b/gi;
const INTERNAL_ID_REGEX = /\b(?:R\d{3}|D\d{4})\b/g;
const KEY_VALUE_ID_REGEX =
  /\b(?:order_id|confirmation_id|dish_id|restaurant_id)\s*[:=]\s*[^\s,;)]+/gi;
const TOOL_TRACE_SECTION_REGEX = /\bTool calls\s*\(\d+\)[\s\S]*$/i;
const ERROR_CODE_REGEX = /\b[A-Z]{2,}(?:_[A-Z0-9]{2,})+\b/g;

/**
 * Cleans Genie's reply for spoken output: removes order/confirmation/dish/restaurant IDs,
 * tool trace sections, error codes, and Markdown symbols.
 */
export function sanitizeTextForSpeech(text: string): string {
  return text
    .replace(TOOL_TRACE_SECTION_REGEX, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(KEY_VALUE_ID_REGEX, "")
    .replace(UUID_REGEX, "")
    .replace(SHORT_ORDER_ID_REGEX, "your order")
    .replace(INTERNAL_ID_REGEX, "")
    .replace(ERROR_CODE_REGEX, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[*_`#]+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .trim();
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser synthesis errors
  }
}

export function speakText(
  rawText: string,
  lang: SpeechLanguage,
  callbacks: { onStart?: () => void; onEnd?: () => void } = {},
): boolean {
  if (!isSpeechSynthesisSupported()) return false;
  const cleaned = sanitizeTextForSpeech(rawText);
  if (!cleaned) return false;

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(cleaned);
    utterance.lang = lang;

    const voices = synth.getVoices();
    const langPrefix = lang.split("-")[0]?.toLowerCase() ?? "en";
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
    if (matchedVoice) {
      utterance.voice = matchedVoice;
    }

    utterance.onstart = () => callbacks.onStart?.();
    utterance.onend = () => callbacks.onEnd?.();
    utterance.onerror = () => callbacks.onEnd?.();

    synth.speak(utterance);
    return true;
  } catch {
    callbacks.onEnd?.();
    return false;
  }
}
