import {
  AllergenSchema,
  VegTypeSchema,
  type Allergen,
  type Diet,
  type Profile,
} from "@twiggy/shared";
import { normalizeSearchText, stripDishSuffix } from "./query-match.js";

const KNOWN_ALLERGENS = new Set<string>(AllergenSchema.options);
const KNOWN_VEG_TYPES = new Set<string>(VegTypeSchema.options);

export interface GuardrailDishInput {
  id: string;
  name: string;
  veg_type: unknown;
  jain_friendly: unknown;
  allergens: unknown;
}

export type GuardrailResult =
  | { allowed: true }
  | {
      allowed: false;
      code: "DIET_BLOCKED" | "ALLERGEN_BLOCKED";
      message: string;
      details: Record<string, unknown>;
    };

export function mergeAllergens(
  ...lists: Array<readonly string[] | undefined | null>
): Allergen[] {
  const merged = new Set<Allergen>();
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      if (KNOWN_ALLERGENS.has(item)) {
        merged.add(item as Allergen);
      }
    }
  }
  return Array.from(merged).sort();
}

/**
 * Fail-closed diet check.
 * Unknown veg_type or non-boolean jain_friendly (for Jain diet) is blocked.
 */
export function checkDiet(
  dish: Pick<GuardrailDishInput, "id" | "name" | "veg_type" | "jain_friendly">,
  diet: Diet,
): GuardrailResult {
  if (typeof dish.veg_type !== "string" || !KNOWN_VEG_TYPES.has(dish.veg_type)) {
    return {
      allowed: false,
      code: "DIET_BLOCKED",
      message: `Dish ${dish.id} (${dish.name}) has unknown diet metadata and is blocked for safety.`,
      details: { dish_id: dish.id, diet, reason: "UNKNOWN_DIET_DATA" },
    };
  }

  switch (diet) {
    case "jain": {
      if (dish.veg_type !== "veg" || dish.jain_friendly !== true) {
        return {
          allowed: false,
          code: "DIET_BLOCKED",
          message: `Dish ${dish.id} (${dish.name}) is not allowed for a Jain diet.`,
          details: {
            dish_id: dish.id,
            diet,
            veg_type: dish.veg_type,
            jain_friendly: dish.jain_friendly,
          },
        };
      }
      return { allowed: true };
    }
    case "veg": {
      if (dish.veg_type !== "veg") {
        return {
          allowed: false,
          code: "DIET_BLOCKED",
          message: `Dish ${dish.id} (${dish.name}) is not vegetarian.`,
          details: { dish_id: dish.id, diet, veg_type: dish.veg_type },
        };
      }
      return { allowed: true };
    }
    case "eggetarian": {
      if (dish.veg_type !== "veg" && dish.veg_type !== "egg") {
        return {
          allowed: false,
          code: "DIET_BLOCKED",
          message: `Dish ${dish.id} (${dish.name}) is not allowed for an eggetarian diet.`,
          details: { dish_id: dish.id, diet, veg_type: dish.veg_type },
        };
      }
      return { allowed: true };
    }
    case "nonveg":
      return { allowed: true };
    default: {
      return {
        allowed: false,
        code: "DIET_BLOCKED",
        message: `Dish ${dish.id} (${dish.name}) is blocked due to unknown diet policy.`,
        details: { dish_id: dish.id, diet, reason: "UNKNOWN_DIET_POLICY" },
      };
    }
  }
}

/**
 * Fail-closed allergen check.
 * If the user has any active allergen restriction and the dish's allergen list
 * is missing, non-array, or contains unknown entries, the dish is blocked.
 */
export function checkAllergens(
  dish: Pick<GuardrailDishInput, "id" | "name" | "allergens">,
  activeAllergens: readonly string[],
): GuardrailResult {
  if (activeAllergens.length === 0) {
    return { allowed: true };
  }

  if (!Array.isArray(dish.allergens)) {
    return {
      allowed: false,
      code: "ALLERGEN_BLOCKED",
      message: `Dish ${dish.id} (${dish.name}) has missing allergen data and is blocked for your safety.`,
      details: { dish_id: dish.id, reason: "MISSING_ALLERGEN_DATA" },
    };
  }

  for (const raw of dish.allergens) {
    if (typeof raw !== "string" || !KNOWN_ALLERGENS.has(raw)) {
      return {
        allowed: false,
        code: "ALLERGEN_BLOCKED",
        message: `Dish ${dish.id} (${dish.name}) has unknown allergen data and is blocked for your safety.`,
        details: { dish_id: dish.id, reason: "UNKNOWN_ALLERGEN_DATA" },
      };
    }
  }

  const restricted = new Set(activeAllergens);
  const matched = dish.allergens.filter((a): a is string => restricted.has(a));
  if (matched.length > 0) {
    return {
      allowed: false,
      code: "ALLERGEN_BLOCKED",
      message: `Dish ${dish.id} (${dish.name}) contains blocked allergen(s): ${matched.join(", ")}.`,
      details: { dish_id: dish.id, matched_allergens: matched },
    };
  }

  return { allowed: true };
}

export function checkDishAllowed(
  dish: GuardrailDishInput,
  profile: Pick<Profile, "diet" | "allergens">,
  extraExcludedAllergens: readonly string[] = [],
): GuardrailResult {
  const dietResult = checkDiet(dish, profile.diet);
  if (!dietResult.allowed) return dietResult;

  for (const raw of [...(profile.allergens ?? []), ...extraExcludedAllergens]) {
    if (typeof raw !== "string" || !KNOWN_ALLERGENS.has(raw)) {
      return {
        allowed: false,
        code: "ALLERGEN_BLOCKED",
        message: `Dish ${dish.id} (${dish.name}) is blocked because restriction "${String(raw)}" is unrecognized.`,
        details: { dish_id: dish.id, reason: "UNKNOWN_RESTRICTION" },
      };
    }
  }

  const activeAllergens = mergeAllergens(
    profile.allergens,
    extraExcludedAllergens,
  );
  return checkAllergens(dish, activeAllergens);
}

export function matchesDislikes(
  dishName: string,
  dislikes: readonly string[],
): boolean {
  if (dislikes.length === 0) return false;
  const full = normalizeSearchText(dishName);
  const base = normalizeSearchText(stripDishSuffix(dishName));
  return dislikes.some((raw) => {
    const token = normalizeSearchText(raw);
    return token.length > 0 && (full.includes(token) || base.includes(token));
  });
}

export const DEFAULT_HIGH_VALUE_THRESHOLD = 2000;

export function evaluateBudget(
  total: number,
  budgetLimit: number | null,
  highValueThreshold: number = DEFAULT_HIGH_VALUE_THRESHOLD,
): {
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value_confirmation: boolean;
} {
  const overBudget = budgetLimit !== null && total > budgetLimit;
  return {
    budget_limit: budgetLimit,
    over_budget: overBudget,
    over_budget_by: overBudget && budgetLimit !== null ? total - budgetLimit : null,
    requires_high_value_confirmation: total > highValueThreshold,
  };
}
