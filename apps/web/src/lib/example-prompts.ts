export type PromptLanguage = "English" | "Hinglish" | "Tenglish";
export type TimeBucket = "morning" | "lunch" | "evening" | "dinner";
export type DietBucket = "jain" | "veg" | "egg" | "nonveg";

export interface ExamplePromptItem {
  id: string;
  label: PromptLanguage;
  text: string;
  diets: readonly DietBucket[];
  times: readonly TimeBucket[];
  minPrice: number;
  maxCap?: number;
  allergens?: readonly string[];
  keywords?: readonly string[];
}

export interface DisplayedExamplePrompt {
  id: string;
  label: PromptLanguage;
  text: string;
}

export interface ExamplePromptProfile {
  user_id?: string;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  food_types?: readonly ("veg" | "egg" | "nonveg" | "jain")[] | null;
  allergens?: readonly string[];
  dislikes?: readonly string[];
  default_budget?: number | null;
}

export interface SimpleStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const EXAMPLE_PROMPTS_STORAGE_PREFIX = "twiggy_example_prompts_v1:";

/**
 * Curated pool of 36 short prompts across English, Hinglish, and Tenglish.
 * Every dish/category referenced here exists in data/dishes.json with matching
 * veg_type, jain_friendly, allergens, and minimum price.
 * Absent categories (soup, drinks, tea, coffee, juice, lassi, ice cream, smoothie)
 * are intentionally excluded.
 */
export const EXAMPLE_PROMPT_POOL: readonly ExamplePromptItem[] = [
  // ---------- Morning (Breakfast) ----------
  {
    id: "m-en-idli",
    label: "English",
    text: "Hot idli sambar for breakfast",
    diets: ["jain", "veg"],
    times: ["morning"],
    minPrice: 184,
    keywords: ["idli", "sambar"],
  },
  {
    id: "m-hi-vada",
    label: "Hinglish",
    text: "Crispy medu vada dikhao subah ke liye",
    diets: ["jain", "veg"],
    times: ["morning"],
    minPrice: 184,
    keywords: ["medu vada", "vada"],
  },
  {
    id: "m-te-upma",
    label: "Tenglish",
    text: "Light rava upma morning ki chupinchu",
    diets: ["jain", "veg"],
    times: ["morning"],
    minPrice: 184,
    allergens: ["gluten", "tree_nut"],
    keywords: ["upma"],
  },
  {
    id: "m-en-dosa",
    label: "English",
    text: "Mysore masala dosa under ₹300",
    diets: ["veg"],
    times: ["morning", "dinner"],
    minPrice: 184,
    maxCap: 300,
    keywords: ["dosa", "masala dosa"],
  },
  {
    id: "m-hi-sprouts",
    label: "Hinglish",
    text: "Healthy sprouts chaat order karna hai",
    diets: ["jain", "veg"],
    times: ["morning", "evening"],
    minPrice: 218,
    keywords: ["sprouts", "chaat"],
  },
  {
    id: "m-te-idli",
    label: "Tenglish",
    text: "Quick idli sambar suggest cheyyi",
    diets: ["jain", "veg"],
    times: ["morning"],
    minPrice: 184,
    keywords: ["idli", "sambar"],
  },
  {
    id: "m-hi-kathi",
    label: "Hinglish",
    text: "Chicken kathi roll jaldi dikhao",
    diets: ["nonveg"],
    times: ["morning", "evening"],
    minPrice: 92,
    allergens: ["gluten", "egg"],
    keywords: ["chicken", "kathi roll", "roll"],
  },
  {
    id: "m-te-egg-rice",
    label: "Tenglish",
    text: "Egg fried rice fast ga recommend cheyyi",
    diets: ["egg"],
    times: ["morning", "lunch", "dinner"],
    minPrice: 184,
    allergens: ["egg", "soy"],
    keywords: ["egg", "fried rice"],
  },

  // ---------- Lunch ----------
  {
    id: "l-en-lemon-rice",
    label: "English",
    text: "Simple lemon rice for lunch",
    diets: ["jain", "veg"],
    times: ["lunch"],
    minPrice: 184,
    allergens: ["peanut"],
    keywords: ["lemon rice", "rice"],
  },
  {
    id: "l-hi-jeera-rice",
    label: "Hinglish",
    text: "Simple jeera rice dikhao lunch ke liye",
    diets: ["jain", "veg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    keywords: ["jeera rice", "rice"],
  },
  {
    id: "l-te-khichdi",
    label: "Tenglish",
    text: "Light millet khichdi lunch ki cheppu",
    diets: ["jain", "veg"],
    times: ["lunch", "dinner"],
    minPrice: 218,
    keywords: ["khichdi", "millet"],
  },
  {
    id: "l-en-quinoa",
    label: "English",
    text: "Healthy quinoa salad for lunch",
    diets: ["jain", "veg"],
    times: ["lunch", "evening"],
    minPrice: 218,
    allergens: ["tree_nut"],
    keywords: ["quinoa", "salad"],
  },
  {
    id: "l-hi-paneer-biryani",
    label: "Hinglish",
    text: "Koi acchi paneer biryani dikhao",
    diets: ["veg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    allergens: ["dairy", "tree_nut"],
    keywords: ["paneer", "biryani"],
  },
  {
    id: "l-te-veg-biryani",
    label: "Tenglish",
    text: "Spicy veg dum biryani lunch ki chupinchu",
    diets: ["veg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    allergens: ["tree_nut"],
    keywords: ["biryani", "veg dum biryani"],
  },
  {
    id: "l-en-dal-makhani",
    label: "English",
    text: "Dal makhani under ₹300",
    diets: ["veg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    maxCap: 300,
    allergens: ["dairy"],
    keywords: ["dal makhani", "dal"],
  },
  {
    id: "l-en-egg-biryani",
    label: "English",
    text: "Spicy egg biryani under ₹300",
    diets: ["egg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    maxCap: 300,
    allergens: ["egg"],
    keywords: ["egg", "biryani"],
  },
  {
    id: "l-hi-egg-biryani",
    label: "Hinglish",
    text: "Egg biryani lunch ke liye batao",
    diets: ["egg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    allergens: ["egg"],
    keywords: ["egg", "biryani"],
  },
  {
    id: "l-en-chicken-biryani",
    label: "English",
    text: "Hyderabadi chicken biryani for lunch",
    diets: ["nonveg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    keywords: ["chicken", "biryani"],
  },
  {
    id: "l-hi-mutton-biryani",
    label: "Hinglish",
    text: "Mast mutton biryani dikhao lunch mein",
    diets: ["nonveg"],
    times: ["lunch", "dinner"],
    minPrice: 184,
    keywords: ["mutton", "biryani"],
  },
  {
    id: "l-te-grilled-chicken",
    label: "Tenglish",
    text: "Healthy grilled chicken bowl chupinchu",
    diets: ["nonveg"],
    times: ["lunch", "dinner"],
    minPrice: 218,
    keywords: ["chicken", "grilled chicken"],
  },
  {
    id: "l-te-prawn-curry",
    label: "Tenglish",
    text: "Spicy prawn curry lunch ki suggest cheyyi",
    diets: ["nonveg"],
    times: ["lunch", "dinner"],
    minPrice: 319,
    allergens: ["shellfish"],
    keywords: ["prawn", "curry"],
  },

  // ---------- Evening (Snacks & Sweets) ----------
  {
    id: "e-en-sprouts",
    label: "English",
    text: "Light sprouts chaat this evening",
    diets: ["jain", "veg"],
    times: ["evening"],
    minPrice: 218,
    keywords: ["sprouts", "chaat"],
  },
  {
    id: "e-hi-vada-pav",
    label: "Hinglish",
    text: "Garama garam vada pav dikhao",
    diets: ["veg"],
    times: ["evening"],
    minPrice: 92,
    allergens: ["gluten", "peanut"],
    keywords: ["vada pav"],
  },
  {
    id: "e-te-dabeli",
    label: "Tenglish",
    text: "Budget lo dabeli evening snack ki chupinchu",
    diets: ["veg"],
    times: ["evening"],
    minPrice: 92,
    allergens: ["gluten", "peanut"],
    keywords: ["dabeli"],
  },
  {
    id: "e-en-rasmalai",
    label: "English",
    text: "Sweet rasmalai under ₹200",
    diets: ["jain", "veg"],
    times: ["evening", "dinner"],
    minPrice: 100,
    maxCap: 200,
    allergens: ["dairy", "tree_nut"],
    keywords: ["rasmalai", "sweet", "dessert"],
  },
  {
    id: "e-hi-custard",
    label: "Hinglish",
    text: "Meethe mein fruit custard dikhao",
    diets: ["jain", "veg"],
    times: ["evening", "dinner"],
    minPrice: 100,
    allergens: ["dairy"],
    keywords: ["fruit custard", "custard", "dessert"],
  },
  {
    id: "e-te-gulab-jamun",
    label: "Tenglish",
    text: "Sweet gulab jamun evening ki cheppu",
    diets: ["veg"],
    times: ["evening", "dinner"],
    minPrice: 100,
    allergens: ["dairy", "gluten"],
    keywords: ["gulab jamun", "sweet", "dessert"],
  },
  {
    id: "e-en-chilli-paneer",
    label: "English",
    text: "Crispy chilli paneer for an evening snack",
    diets: ["veg"],
    times: ["evening", "dinner"],
    minPrice: 184,
    allergens: ["dairy", "soy"],
    keywords: ["chilli paneer", "paneer"],
  },
  {
    id: "e-hi-manchurian",
    label: "Hinglish",
    text: "Spicy veg manchurian dikhao",
    diets: ["veg"],
    times: ["evening", "dinner"],
    minPrice: 184,
    allergens: ["gluten", "soy"],
    keywords: ["manchurian"],
  },
  {
    id: "e-en-brownie",
    label: "English",
    text: "Chocolate brownie under ₹200",
    diets: ["egg"],
    times: ["evening", "dinner"],
    minPrice: 100,
    maxCap: 200,
    allergens: ["egg", "gluten", "dairy"],
    keywords: ["brownie", "chocolate", "dessert"],
  },
  {
    id: "e-te-kathi",
    label: "Tenglish",
    text: "Quick chicken kathi roll snack ki chupinchu",
    diets: ["nonveg"],
    times: ["evening"],
    minPrice: 92,
    allergens: ["gluten", "egg"],
    keywords: ["chicken", "kathi roll", "roll"],
  },

  // ---------- Dinner ----------
  {
    id: "d-en-khichdi",
    label: "English",
    text: "Comforting millet khichdi for dinner",
    diets: ["jain", "veg"],
    times: ["dinner"],
    minPrice: 218,
    keywords: ["khichdi", "millet"],
  },
  {
    id: "d-hi-dosa",
    label: "Hinglish",
    text: "Dinner ke liye mysore masala dosa batao",
    diets: ["veg"],
    times: ["dinner"],
    minPrice: 184,
    keywords: ["dosa", "masala dosa"],
  },
  {
    id: "d-te-fried-rice",
    label: "Tenglish",
    text: "Spicy schezwan fried rice dinner ki cheppu",
    diets: ["veg"],
    times: ["dinner", "lunch"],
    minPrice: 184,
    allergens: ["soy"],
    keywords: ["fried rice", "schezwan"],
  },
  {
    id: "d-en-spicy-jain",
    label: "English",
    text: "Quick medu vada and idli sambar for dinner",
    diets: ["jain", "veg"],
    times: ["dinner"],
    minPrice: 184,
    keywords: ["medu vada", "idli", "sambar"],
  },
  {
    id: "d-hi-egg-fried-rice",
    label: "Hinglish",
    text: "Egg fried rice dinner ke liye dikhao",
    diets: ["egg"],
    times: ["dinner"],
    minPrice: 184,
    allergens: ["egg", "soy"],
    keywords: ["egg", "fried rice"],
  },
  {
    id: "d-te-chettinad",
    label: "Tenglish",
    text: "Spicy chettinad chicken dinner ki chupinchu",
    diets: ["nonveg"],
    times: ["dinner", "lunch"],
    minPrice: 184,
    keywords: ["chicken", "chettinad"],
  },
  {
    id: "d-hi-kung-pao",
    label: "Hinglish",
    text: "Dinner mein kung pao chicken dikhao",
    diets: ["nonveg"],
    times: ["dinner"],
    minPrice: 184,
    allergens: ["peanut", "soy"],
    keywords: ["chicken", "kung pao"],
  },
  {
    id: "d-en-fish-fry",
    label: "English",
    text: "Crispy fish fry for dinner",
    diets: ["nonveg"],
    times: ["dinner", "lunch"],
    minPrice: 319,
    keywords: ["fish", "fish fry"],
  },
  {
    id: "d-hi-crab",
    label: "Hinglish",
    text: "Special crab masala dikhao dinner ke liye",
    diets: ["nonveg"],
    times: ["dinner"],
    minPrice: 319,
    allergens: ["shellfish"],
    keywords: ["crab", "masala"],
  },
  {
    id: "d-te-chicken-biryani",
    label: "Tenglish",
    text: "Hyderabadi chicken biryani dinner ki suggest cheyyi",
    diets: ["nonveg"],
    times: ["dinner", "lunch"],
    minPrice: 184,
    keywords: ["chicken", "biryani"],
  },
];

export function getTimeBucket(hour: number): TimeBucket {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "lunch";
  if (hour >= 17 && hour < 20) return "evening";
  return "dinner";
}

export function getAllowedDietBuckets(
  profile: Pick<ExamplePromptProfile, "diet" | "food_types">,
): Set<DietBucket> {
  const ft = profile.food_types;
  if (ft && ft.length > 0) {
    if (ft.includes("jain")) return new Set<DietBucket>(["jain"]);
    const allowed = new Set<DietBucket>();
    if (ft.includes("veg")) allowed.add("veg");
    if (ft.includes("egg")) allowed.add("egg");
    if (ft.includes("nonveg")) allowed.add("nonveg");
    return allowed;
  }

  switch (profile.diet) {
    case "jain":
      return new Set<DietBucket>(["jain"]);
    case "veg":
      return new Set<DietBucket>(["veg"]);
    case "eggetarian":
      return new Set<DietBucket>(["veg", "egg"]);
    case "nonveg":
      return new Set<DietBucket>(["veg", "egg", "nonveg"]);
  }
}

export function filterExamplePrompts(
  profile: ExamplePromptProfile,
  pool: readonly ExamplePromptItem[] = EXAMPLE_PROMPT_POOL,
): ExamplePromptItem[] {
  const allowedDiets = getAllowedDietBuckets(profile);
  const blockedAllergens = new Set(
    (profile.allergens ?? []).map((a) => a.trim().toLowerCase()),
  );
  const dislikes = (profile.dislikes ?? [])
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const budget =
    typeof profile.default_budget === "number" && profile.default_budget > 0
      ? profile.default_budget
      : null;

  return pool.filter((item) => {
    // Strictly require matching diet bucket (e.g. jain-only users see only jain prompts).
    if (!item.diets.some((d) => allowedDiets.has(d))) {
      return false;
    }
    // Skip prompts featuring dishes that carry a blocked allergen.
    if (
      item.allergens &&
      item.allergens.some((a) => blockedAllergens.has(a.toLowerCase()))
    ) {
      return false;
    }
    // Skip prompts matching any profile dislike keyword.
    if (
      dislikes.length > 0 &&
      dislikes.some(
        (dislike) =>
          item.text.toLowerCase().includes(dislike) ||
          (item.keywords ?? []).some((k) => k.toLowerCase().includes(dislike)),
      )
    ) {
      return false;
    }
    // Skip prompts above the user's default budget or claiming a cap higher than their budget.
    if (budget !== null) {
      if (item.minPrice > budget) return false;
      if (item.maxCap !== undefined && item.maxCap > budget) return false;
    }
    return true;
  });
}

function readPreviousPromptIds(
  storage: SimpleStorageLike | null | undefined,
  userId: string | undefined,
): string[] {
  if (!storage || !userId) return [];
  try {
    const raw = storage.getItem(`${EXAMPLE_PROMPTS_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function writePreviousPromptIds(
  storage: SimpleStorageLike | null | undefined,
  userId: string | undefined,
  ids: string[],
): void {
  if (!storage || !userId) return;
  try {
    storage.setItem(
      `${EXAMPLE_PROMPTS_STORAGE_PREFIX}${userId}`,
      JSON.stringify(ids),
    );
  } catch {
    // ignore storage errors
  }
}

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Picks 3 varied, diet/budget/time-safe example prompts without any LLM call.
 * Remembers the previous set in storage (per user) and avoids showing the same set again.
 */
export function pickExamplePrompts(
  profile: ExamplePromptProfile,
  options: {
    hour?: number;
    storage?: SimpleStorageLike | null;
    previousIds?: readonly string[];
    rng?: () => number;
    pool?: readonly ExamplePromptItem[];
  } = {},
): DisplayedExamplePrompt[] {
  const pool = options.pool ?? EXAMPLE_PROMPT_POOL;
  const rng = options.rng ?? Math.random;
  const bucket = getTimeBucket(options.hour ?? new Date().getHours());
  const prevIds =
    options.previousIds !== undefined
      ? [...options.previousIds]
      : readPreviousPromptIds(options.storage, profile.user_id);
  const prevSet = new Set(prevIds);

  const safe = filterExamplePrompts(profile, pool);
  // If ultra-strict constraints leave fewer than 3 prompts, widen only to diet/budget-safe
  // prompts without changing any backend safety rules.
  const timeMatches = safe.filter((p) => p.times.includes(bucket));
  const otherSafe = safe.filter((p) => !p.times.includes(bucket));

  const chooseFrom = (candidates: ExamplePromptItem[], count: number): ExamplePromptItem[] => {
    const fresh = shuffle(
      candidates.filter((p) => !prevSet.has(p.id)),
      rng,
    );
    const repeat = shuffle(
      candidates.filter((p) => prevSet.has(p.id)),
      rng,
    );
    const ordered = [...fresh, ...repeat];

    const picked: ExamplePromptItem[] = [];
    const pickedIds = new Set<string>();
    const preferredLangs: readonly PromptLanguage[] = [
      "English",
      "Hinglish",
      "Tenglish",
    ];

    // Prefer 1 English, 1 Hinglish, and 1 Tenglish when available.
    for (const lang of preferredLangs) {
      if (picked.length >= count) break;
      const match = ordered.find(
        (p) => p.label === lang && !pickedIds.has(p.id),
      );
      if (match) {
        picked.push(match);
        pickedIds.add(match.id);
      }
    }

    for (const item of ordered) {
      if (picked.length >= count) break;
      if (!pickedIds.has(item.id)) {
        picked.push(item);
        pickedIds.add(item.id);
      }
    }

    return picked;
  };

  let chosen = chooseFrom(timeMatches, 3);
  if (chosen.length < 3) {
    const chosenIds = new Set(chosen.map((c) => c.id));
    const remaining = otherSafe.filter((p) => !chosenIds.has(p.id));
    chosen = [...chosen, ...chooseFrom(remaining, 3 - chosen.length)];
  }

  // Guarantee the chosen set differs from last time whenever another combination exists.
  if (
    chosen.length === 3 &&
    sameIdSet(
      chosen.map((c) => c.id),
      prevIds,
    ) &&
    safe.length > 3
  ) {
    const replacement = safe.find((p) => !prevSet.has(p.id));
    if (replacement) {
      chosen = [chosen[0]!, chosen[1]!, replacement];
    }
  }

  const result: DisplayedExamplePrompt[] = chosen.map((p) => ({
    id: p.id,
    label: p.label,
    text: p.text,
  }));

  writePreviousPromptIds(
    options.storage,
    profile.user_id,
    result.map((r) => r.id),
  );

  return result;
}

export function getBrowserLocalStorage(): SimpleStorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
