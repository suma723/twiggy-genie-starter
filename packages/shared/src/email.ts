const LOCAL_PART_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const TLD_PATTERN = /^[a-z]{2,24}$/i;

const DOMAIN_TYPO_MAP: Record<string, string> = {
  "gmail.con": "gmail.com",
  "gmail.cmo": "gmail.com",
  "gmail.ocm": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.om": "gmail.com",
  "gmial.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gmali.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmeil.com": "gmail.com",
  "gmail.vom": "gmail.com",
  "yahoo.con": "yahoo.com",
  "yahoo.cmo": "yahoo.com",
  "yahoo.ocm": "yahoo.com",
  "yahoo.cm": "yahoo.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "yhaoo.com": "yahoo.com",
  "hotmail.con": "hotmail.com",
  "hotmail.cmo": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "hotmial.com": "hotmail.com",
  "hotnail.com": "hotmail.com",
  "outlook.con": "outlook.com",
  "outlook.cmo": "outlook.com",
  "outlok.com": "outlook.com",
  "outllok.com": "outlook.com",
  "outook.com": "outlook.com",
  "icloud.con": "icloud.com",
  "iclould.com": "icloud.com",
  "icoud.com": "icloud.com",
  "protonmail.con": "protonmail.com",
  "protomail.com": "protonmail.com",
  "live.con": "live.com",
};

const POPULAR_DOMAINS = [
  "gmail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "protonmail.com",
  "proton.me",
  "live.com",
] as const;

const COMMON_TLD_TYPOS: Record<string, string> = {
  con: "com",
  cmo: "com",
  ocm: "com",
  vom: "com",
  xom: "com",
  ogr: "org",
  nte: "net",
  ent: "net",
};

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const prev = Array.from({ length: n + 1 }, (_, j) => j);
  const curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
    }
    for (let j = 0; j <= n; j++) prev[j] = curr[j]!;
  }
  return prev[n]!;
}

/**
 * Strict email format validator:
 * - max 254 chars, single '@', non-empty local (<=64) and domain (<=253)
 * - no leading/trailing dots or consecutive '..' in local or domain
 * - valid DNS labels and ASCII alphabetic TLD (2..24 chars)
 */
export function isStrictValidEmail(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  if (email.length === 0 || email.length > 254) return false;
  if (/\s/.test(email)) return false;

  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) return false;

  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  if (local.length > 64 || domain.length < 4 || domain.length > 253) {
    return false;
  }

  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }
  if (!LOCAL_PART_PATTERN.test(local)) return false;

  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DOMAIN_LABEL_PATTERN.test(label)) return false;
  }
  const tld = labels[labels.length - 1]!;
  if (!TLD_PATTERN.test(tld)) return false;

  return true;
}

/**
 * Returns a suggested correction for common email domain typos (e.g. gmail.con -> gmail.com),
 * or null if no suggestion is warranted.
 */
export function suggestEmailTypo(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!isStrictValidEmail(email)) return null;

  const atIndex = email.indexOf("@");
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);

  if (POPULAR_DOMAINS.includes(domain as (typeof POPULAR_DOMAINS)[number])) {
    return null;
  }

  const mapped = DOMAIN_TYPO_MAP[domain];
  if (mapped) {
    return `${local}@${mapped}`;
  }

  for (const popular of POPULAR_DOMAINS) {
    if (Math.abs(domain.length - popular.length) <= 1 && levenshtein(domain, popular) === 1) {
      return `${local}@${popular}`;
    }
  }

  const labels = domain.split(".");
  const lastIdx = labels.length - 1;
  const fixedTld = COMMON_TLD_TYPOS[labels[lastIdx]!];
  if (fixedTld) {
    labels[lastIdx] = fixedTld;
    return `${local}@${labels.join(".")}`;
  }

  return null;
}

export function extractEmailDomain(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const atIndex = email.indexOf("@");
  if (atIndex <= 0 || atIndex !== email.lastIndexOf("@")) return null;
  const domain = email.slice(atIndex + 1);
  return domain.length > 0 ? domain : null;
}
