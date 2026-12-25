export type ConfirmationIntent = "confirm" | "decline" | "other";

/**
 * Normalizes a chat message for deterministic confirmation matching.
 * Strips punctuation except commas/apostrophes? No — we keep comma/clause
 * checks explicit below so "yes, but remove raita" is NEVER treated as confirm.
 */
function normalize(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[!.?।]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Exact pure confirmation phrases across English, Hinglish, and Tenglish.
 * Anything with extra clauses, edits, or conditions MUST NOT match.
 */
const PURE_CONFIRM_PHRASES = new Set<string>([
  // English
  "yes",
  "yes please",
  "yep",
  "yeah",
  "yup",
  "ok",
  "okay",
  "sure",
  "confirm",
  "confirmed",
  "place it",
  "place order",
  "place the order",
  "order it",
  "order now",
  "go ahead",
  "proceed",
  "yes go ahead",
  "yes place it",
  "yes place the order",
  "yes confirm",
  "yes order it",
  "do it",
  // Hinglish
  "haan",
  "ha",
  "han",
  "haa",
  "haan ji",
  "ha ji",
  "haanji",
  "theek hai",
  "thik hai",
  "theek h",
  "thik h",
  "chalo",
  "kar do",
  "kardo",
  "order kar do",
  "order kardo",
  "place kar do",
  "place kardo",
  "haan kar do",
  "haan kardo",
  "haan order kar do",
  "haan place kar do",
  "haan place it",
  "bilkul",
  "pakka",
  // Tenglish (Telugu in Latin script)
  "avunu",
  "avnu",
  "avunu andi",
  "sare",
  "sarey",
  "saree",
  "sari",
  "sare andi",
  "cheyandi",
  "chesey",
  "cheseyi",
  "chey",
  "order cheyandi",
  "order chesey",
  "order cheseyi",
  "order chey",
  "place cheyandi",
  "place chesey",
  "place cheseyi",
  "avunu cheyandi",
  "avunu chesey",
  "avunu place cheyandi",
  "sare cheyandi",
  "sare chesey",
  "sare order cheyandi",
  "sare place cheyandi",
  "alage",
]);

/**
 * Exact pure decline/cancel phrases across English, Hinglish, and Tenglish.
 */
const PURE_DECLINE_PHRASES = new Set<string>([
  "no",
  "nope",
  "nah",
  "no thanks",
  "cancel",
  "stop",
  "dont",
  "don't",
  "don't order",
  "dont order",
  "nahi",
  "nahin",
  "na",
  "mat karo",
  "mat kardo",
  "nahi chahiye",
  "cancel karo",
  "cancel kar do",
  "rakh do",
  "rehne do",
  "voddu",
  "oddu",
  "vaddu",
  "vaddandi",
  "oddandi",
  "cancel cheyandi",
  "cancel chesey",
  "oddu andi",
  "voddu andi",
]);

/**
 * Guard words indicating a condition, edit, or contradiction in any of the
 * 3 supported languages (English, Hinglish, Tenglish).
 */
const CONDITION_OR_EDIT_WORDS = new Set<string>([
  "but",
  "however",
  "except",
  "instead",
  "without",
  "remove",
  "delete",
  "add",
  "change",
  "swap",
  "replace",
  "make",
  "less",
  "more",
  "extra",
  "actually",
  "wait",
  "only",
  "par",
  "lekin",
  "magar",
  "hata",
  "hatao",
  "hatado",
  "nikal",
  "nikalo",
  "kam",
  "zyada",
  "badlo",
  "aur",
  "nahi",
  "nahin",
  "kani",
  "kaani",
  "kadu",
  "kaadu",
  "teseyi",
  "teeseyi",
  "tisi",
  "theeseyi",
  "pettu",
  "marchu",
  "tagginchu",
  "penchu",
  "okati",
  "rendu",
  "inkoti",
  "voddu",
  "oddu",
]);

/**
 * Classifies a user message strictly in code (never trusting an LLM).
 * Only a pure, unconditional confirmation returns "confirm".
 */
export function classifyConfirmationIntent(rawText: string): ConfirmationIntent {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) return "other";

  // Questions are never confirmations.
  if (trimmed.includes("?")) return "other";

  const norm = normalize(trimmed);
  if (norm.length === 0) return "other";

  // Fast exact checks before punctuation/word inspection
  if (PURE_CONFIRM_PHRASES.has(norm)) return "confirm";
  if (PURE_DECLINE_PHRASES.has(norm)) return "decline";

  // Allow optional single trailing comma stripped ("yes, please") ONLY if still exact
  const cleanPhrase = norm
    .replace(/[,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // If the original message had a comma/semicolon and contains any condition/edit word,
  // it is definitely NOT a pure confirmation.
  const tokens = cleanPhrase.split(" ");
  if (tokens.some((t) => CONDITION_OR_EDIT_WORDS.has(t))) {
    return "other";
  }

  if (PURE_CONFIRM_PHRASES.has(cleanPhrase)) return "confirm";
  if (PURE_DECLINE_PHRASES.has(cleanPhrase)) return "decline";

  return "other";
}

export function buildSecondConfirmationMessage(pending: {
  total: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value: boolean;
}): string {
  const reasons: string[] = [];
  if (pending.over_budget && pending.budget_limit !== null) {
    reasons.push(
      `it is ₹${pending.over_budget_by ?? pending.total - pending.budget_limit} over your ₹${pending.budget_limit} budget`,
    );
  }
  if (pending.requires_high_value) {
    reasons.push("the total is above ₹2,000");
  }
  const reasonText =
    reasons.length > 0 ? ` because ${reasons.join(" and ")}` : "";
  return `One more confirmation needed: your order total is ₹${pending.total}${reasonText}. Reply "yes" again (or click Confirm) to place it, or tell me what to change.`;
}
