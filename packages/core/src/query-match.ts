const DISH_SUFFIX_PATTERN = /\s*\((regular|large|special|combo)\)\s*$/i;

export function stripDishSuffix(name: string): string {
  return name.replace(DISH_SUFFIX_PATTERN, "").trim();
}

export function normalizeSearchText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function matchesDishQuery(dishName: string, query: string): boolean {
  const q = normalizeSearchText(query);
  if (!q) return true;
  const full = normalizeSearchText(dishName);
  const base = normalizeSearchText(stripDishSuffix(dishName));
  return full.includes(q) || base.includes(q);
}
