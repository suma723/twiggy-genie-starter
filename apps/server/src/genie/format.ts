import type { ChatMessageInput } from "@twiggy/shared";

export type ChatLanguage = "english" | "hinglish" | "tenglish";

const TENGLISH_MARKERS = new Set([
  "avunu",
  "avnu",
  "sare",
  "sarey",
  "saree",
  "andi",
  "cheyandi",
  "chesey",
  "cheseyi",
  "chey",
  "naku",
  "naaku",
  "kavali",
  "kaavali",
  "pettu",
  "teseyi",
  "teeseyi",
  "kani",
  "kaani",
  "voddu",
  "oddu",
  "okati",
  "rendu",
  "chalu",
  "chaalu",
  "nundi",
  "ayindi",
  "ekkadiki",
  "entha",
]);

const HINGLISH_MARKERS = new Set([
  "haan",
  "han",
  "haanji",
  "nahi",
  "nahin",
  "mujhe",
  "muje",
  "chahiye",
  "karo",
  "kardo",
  "bhai",
  "yaar",
  "theek",
  "thik",
  "bilkul",
  "pakka",
  "ek",
  "do",
  "mera",
  "meri",
  "mere",
  "kya",
  "hai",
  "h",
  "par",
  "lekin",
  "hatao",
  "nikalo",
  "kam",
  "zyada",
  "khana",
  "bhej",
  "bhejo",
  "chalo",
  "accha",
  "acha",
  "bahut",
  "dedo",
  "de",
  "se",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Detects whether the user is chatting in English, Hinglish, or Tenglish
 * based on recent user messages (weighting the latest user message slightly more).
 */
export function detectChatLanguage(
  messages: readonly ChatMessageInput[],
): ChatLanguage {
  let hinglishScore = 0;
  let tenglishScore = 0;

  const userMessages = messages.filter((m) => m.role === "user").slice(-6);
  for (let i = 0; i < userMessages.length; i++) {
    const msg = userMessages[i]!;
    const weight = i === userMessages.length - 1 ? 2 : 1;
    for (const token of tokenize(msg.content)) {
      if (TENGLISH_MARKERS.has(token)) tenglishScore += weight;
      if (HINGLISH_MARKERS.has(token)) hinglishScore += weight;
    }
  }

  if (tenglishScore === 0 && hinglishScore === 0) {
    return "english";
  }
  return tenglishScore >= hinglishScore ? "tenglish" : "hinglish";
}

/**
 * Returns a short human-readable order number (first 8 hex characters, e.g. #A2118333).
 * Keep the full UUID internally for tracking and cancelling.
 */
export function shortOrderNumber(orderId: string): string {
  const clean = orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
  return `#${clean}`;
}

/**
 * Strips raw Markdown formatting symbols so replies always render cleanly as plain text.
 */
export function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/\n?```$/, ""),
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
    .replace(/(?<!_)_([^_\n]+)_(?!_)/g, "$1")
    .replace(/^\s*\*\s+/gm, "- ")
    .replace(/\*/g, "")
    .replace(/`/g, "")
    .replace(/^#{1,6}\s+/gm, "");
}

const UUID_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

/**
 * Replaces full UUIDs (known order IDs and any UUID pattern, case-insensitive)
 * with short order numbers (#XXXXXXXX) in user-facing text.
 */
export function replaceOrderUuidsWithShort(
  text: string,
  orderIds: readonly string[] = [],
): string {
  let out = text;
  for (const id of orderIds) {
    if (id) {
      out = out.replace(
        new RegExp(id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        shortOrderNumber(id),
      );
    }
  }
  return out.replace(UUID_REGEX, (match) => shortOrderNumber(match));
}

export function sanitizeUserFacingText(
  text: string,
  orderIds: readonly string[] = [],
): string {
  return replaceOrderUuidsWithShort(stripMarkdown(text), orderIds);
}

export function formatOrderPlacedMessage(
  order: {
    order_id: string;
    restaurant_name: string;
    total: number;
    status: string;
    eta_minutes: number;
  },
  language: ChatLanguage,
): string {
  const code = shortOrderNumber(order.order_id);
  switch (language) {
    case "hinglish":
      return `Order place ho gaya! Order ${code} — ${order.restaurant_name} se ₹${order.total} (status: ${order.status}, ETA: ${order.eta_minutes} min).`;
    case "tenglish":
      return `Order place ayindi! Order ${code} — ${order.restaurant_name} nundi ₹${order.total} (status: ${order.status}, ETA: ${order.eta_minutes} min).`;
    default:
      return `Order placed! Order ${code} from ${order.restaurant_name} for ₹${order.total} (status: ${order.status}, ETA: ${order.eta_minutes} min).`;
  }
}

export function formatSecondConfirmationMessage(
  pending: {
    total: number;
    budget_limit: number | null;
    over_budget: boolean;
    over_budget_by: number | null;
    requires_high_value: boolean;
  },
  language: ChatLanguage,
): string {
  const overBy =
    pending.budget_limit !== null
      ? pending.over_budget_by ?? pending.total - pending.budget_limit
      : 0;

  if (language === "hinglish") {
    const reasons: string[] = [];
    if (pending.over_budget && pending.budget_limit !== null) {
      reasons.push(`ye aapke ₹${pending.budget_limit} budget se ₹${overBy} zyada hai`);
    }
    if (pending.requires_high_value) {
      reasons.push("total ₹2,000 se upar hai");
    }
    const reasonText = reasons.length > 0 ? ` kyunki ${reasons.join(" aur ")}` : "";
    return `Ek aur confirmation chahiye: aapke order ka total ₹${pending.total} hai${reasonText}. Place karne ke liye dobara "haan" reply karein (ya Confirm dabayein), ya batayein kya change karna hai.`;
  }

  if (language === "tenglish") {
    const reasons: string[] = [];
    if (pending.over_budget && pending.budget_limit !== null) {
      reasons.push(`idi mee ₹${pending.budget_limit} budget kanna ₹${overBy} ekkuva`);
    }
    if (pending.requires_high_value) {
      reasons.push("total ₹2,000 paina undi");
    }
    const reasonText = reasons.length > 0 ? ` endukante ${reasons.join(" mariyu ")}` : "";
    return `Inko sari confirmation kavali: mee order total ₹${pending.total}${reasonText}. Place cheyadaniki malli "avunu" reply ivvandi (leda Confirm click cheyandi), leda em marchalo cheppandi.`;
  }

  const reasons: string[] = [];
  if (pending.over_budget && pending.budget_limit !== null) {
    reasons.push(`it is ₹${overBy} over your ₹${pending.budget_limit} budget`);
  }
  if (pending.requires_high_value) {
    reasons.push("the total is above ₹2,000");
  }
  const reasonText = reasons.length > 0 ? ` because ${reasons.join(" and ")}` : "";
  return `One more confirmation needed: your order total is ₹${pending.total}${reasonText}. Reply "yes" again (or click Confirm) to place it, or tell me what to change.`;
}
