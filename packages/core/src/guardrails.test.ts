import { describe, expect, it } from "vitest";
import {
  checkAllergens,
  checkDiet,
  checkDishAllowed,
  evaluateBudget,
  matchesDislikes,
  mergeAllergens,
} from "./guardrails.js";

const vegJainSafe = {
  id: "D1",
  name: "Plain Idli",
  veg_type: "veg",
  jain_friendly: true,
  allergens: [],
};

const vegNonJain = {
  id: "D2",
  name: "Onion Dosa",
  veg_type: "veg",
  jain_friendly: false,
  allergens: ["peanut"],
};

const eggDish = {
  id: "D3",
  name: "Egg Fried Rice",
  veg_type: "egg",
  jain_friendly: false,
  allergens: ["egg", "soy"],
};

const nonVegDish = {
  id: "D4",
  name: "Chicken Biryani",
  veg_type: "nonveg",
  jain_friendly: false,
  allergens: ["dairy"],
};

describe("guardrails: diet checks (fail-closed)", () => {
  it("enforces jain, veg, eggetarian, and nonveg accurately", () => {
    expect(checkDiet(vegJainSafe, "jain").allowed).toBe(true);
    expect(checkDiet(vegNonJain, "jain").allowed).toBe(false);
    expect(checkDiet(eggDish, "jain").allowed).toBe(false);
    expect(checkDiet(nonVegDish, "jain").allowed).toBe(false);

    expect(checkDiet(vegJainSafe, "veg").allowed).toBe(true);
    expect(checkDiet(vegNonJain, "veg").allowed).toBe(true);
    expect(checkDiet(eggDish, "veg").allowed).toBe(false);
    expect(checkDiet(nonVegDish, "veg").allowed).toBe(false);

    expect(checkDiet(vegNonJain, "eggetarian").allowed).toBe(true);
    expect(checkDiet(eggDish, "eggetarian").allowed).toBe(true);
    expect(checkDiet(nonVegDish, "eggetarian").allowed).toBe(false);

    expect(checkDiet(nonVegDish, "nonveg").allowed).toBe(true);
  });

  it("blocks dishes with missing or unknown veg_type / jain_friendly metadata", () => {
    expect(
      checkDiet(
        { id: "DX", name: "Mystery", veg_type: "plant", jain_friendly: true },
        "nonveg",
      ).allowed,
    ).toBe(false);
    expect(
      checkDiet(
        { id: "DY", name: "Mystery", veg_type: "veg", jain_friendly: null },
        "jain",
      ).allowed,
    ).toBe(false);
  });
});

describe("guardrails: allergen checks (fail-closed & additive)", () => {
  it("merges allergen lists additively without duplicates", () => {
    expect(mergeAllergens(["peanut"], ["soy", "peanut"], ["dairy"])).toEqual([
      "dairy",
      "peanut",
      "soy",
    ]);
  });

  it("blocks matching allergens and fails closed on missing/corrupt allergen data", () => {
    expect(checkAllergens(vegNonJain, ["peanut"]).allowed).toBe(false);
    expect(checkAllergens(eggDish, ["egg"]).allowed).toBe(false);
    expect(checkAllergens(eggDish, ["dairy"]).allowed).toBe(true);

    expect(
      checkAllergens({ id: "D9", name: "Unknown", allergens: null }, ["peanut"])
        .allowed,
    ).toBe(false);
    expect(
      checkAllergens(
        { id: "D10", name: "Corrupt", allergens: ["sesame"] },
        ["peanut"],
      ).allowed,
    ).toBe(false);

    // No active allergen restriction permits dishes without allergen matches
    expect(
      checkAllergens({ id: "D11", name: "No Restriction", allergens: null }, [])
        .allowed,
    ).toBe(true);
  });

  it("combines profile allergens with chat exclude_allergens", () => {
    const profile = { diet: "veg" as const, allergens: ["dairy" as const] };
    expect(checkDishAllowed(vegNonJain, profile, []).allowed).toBe(true);
    expect(checkDishAllowed(vegNonJain, profile, ["peanut"]).allowed).toBe(
      false,
    );
    // Fail closed if an unrecognized restriction ever bypasses API validation
    expect(checkDishAllowed(vegJainSafe, profile, ["sesame"]).allowed).toBe(
      false,
    );
  });
});

describe("guardrails: dislikes and budget evaluation", () => {
  it("matches dislikes case-insensitively including base dish names", () => {
    expect(matchesDislikes("Paneer Tikka (Large)", ["paneer"])).toBe(true);
    expect(matchesDislikes("Masala Dosa (Special)", ["mushroom"])).toBe(false);
    expect(matchesDislikes("Masala Dosa", [])).toBe(false);
  });

  it("flags over-budget and high-value totals accurately", () => {
    expect(evaluateBudget(300, 300)).toEqual({
      budget_limit: 300,
      over_budget: false,
      over_budget_by: null,
      requires_high_value_confirmation: false,
    });
    expect(evaluateBudget(450, 300)).toEqual({
      budget_limit: 300,
      over_budget: true,
      over_budget_by: 150,
      requires_high_value_confirmation: false,
    });
    expect(evaluateBudget(2001, null)).toEqual({
      budget_limit: null,
      over_budget: false,
      over_budget_by: null,
      requires_high_value_confirmation: true,
    });
    expect(evaluateBudget(2500, 2000)).toEqual({
      budget_limit: 2000,
      over_budget: true,
      over_budget_by: 500,
      requires_high_value_confirmation: true,
    });
  });
});
