import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXAMPLE_PROMPT_POOL,
  filterExamplePrompts,
  getTimeBucket,
  pickExamplePrompts,
  type SimpleStorageLike,
} from "./example-prompts.ts";

function createMemoryStorage(): SimpleStorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("dynamic example prompts", () => {
  it("contains at least 15 prompts covering English, Hinglish, and Tenglish with no absent items", () => {
    assert.ok(EXAMPLE_PROMPT_POOL.length >= 15);
    const langs = new Set(EXAMPLE_PROMPT_POOL.map((p) => p.label));
    assert.deepEqual(
      [...langs].sort(),
      ["English", "Hinglish", "Tenglish"],
    );

    const banned = [
      "soup",
      "drink",
      "chai",
      "coffee",
      "tea",
      "juice",
      "lassi",
      "ice cream",
      "smoothie",
    ];
    for (const item of EXAMPLE_PROMPT_POOL) {
      const lower = item.text.toLowerCase();
      for (const word of banned) {
        assert.equal(
          new RegExp(`\\b${word}\\b`, "i").test(lower),
          false,
          `Prompt "${item.text}" should not mention absent item "${word}"`,
        );
      }
    }
  });

  it("maps hours to morning, lunch, evening, and dinner buckets", () => {
    assert.equal(getTimeBucket(8), "morning");
    assert.equal(getTimeBucket(13), "lunch");
    assert.equal(getTimeBucket(18), "evening");
    assert.equal(getTimeBucket(21), "dinner");
    assert.equal(getTimeBucket(1), "dinner");
  });

  it("respects diet, food_types, allergens, dislikes, and default budget", () => {
    const vegFiltered = filterExamplePrompts({
      diet: "veg",
      food_types: ["veg"],
      allergens: ["dairy"],
      dislikes: ["dosa"],
      default_budget: 200,
    });
    assert.ok(vegFiltered.length >= 3);
    for (const item of vegFiltered) {
      assert.ok(item.diets.includes("veg"));
      assert.equal(item.diets.includes("nonveg"), false);
      assert.equal(item.diets.includes("egg"), false);
      assert.equal(item.allergens?.includes("dairy") ?? false, false);
      assert.equal(item.text.toLowerCase().includes("dosa"), false);
      assert.ok(item.minPrice <= 200);
      assert.ok(item.maxCap === undefined || item.maxCap <= 200);
    }

    const jainFiltered = filterExamplePrompts({
      diet: "jain",
      food_types: ["jain"],
    });
    assert.ok(jainFiltered.length >= 3);
    for (const item of jainFiltered) {
      assert.ok(item.diets.includes("jain"));
      assert.equal(item.text.toLowerCase().includes("chicken"), false);
      assert.equal(item.text.toLowerCase().includes("egg"), false);
    }
  });

  it("never repeats the exact previous set on the next login or new chat", () => {
    const storage = createMemoryStorage();
    const profile = {
      user_id: "u-1",
      diet: "veg" as const,
      food_types: ["veg"] as const,
      allergens: [] as string[],
      dislikes: [] as string[],
      default_budget: 500,
    };

    const first = pickExamplePrompts(profile, { hour: 20, storage });
    const second = pickExamplePrompts(profile, { hour: 20, storage });
    const third = pickExamplePrompts(profile, { hour: 20, storage });

    assert.equal(first.length, 3);
    assert.equal(second.length, 3);
    assert.equal(third.length, 3);

    const key = (list: { id: string }[]) =>
      list
        .map((x) => x.id)
        .sort()
        .join(",");
    assert.notEqual(key(first), key(second));
    assert.notEqual(key(second), key(third));
  });

  it("prefers time-of-day matching prompts", () => {
    const morning = pickExamplePrompts(
      { user_id: "u-m", diet: "veg", food_types: ["veg"] },
      { hour: 8 },
    );
    const poolById = new Map(EXAMPLE_PROMPT_POOL.map((p) => [p.id, p]));
    assert.equal(morning.length, 3);
    for (const item of morning) {
      assert.ok(poolById.get(item.id)?.times.includes("morning"));
    }
  });
});
