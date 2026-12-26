"use client";

import {
  BASE_FOOD_TYPES,
  FOOD_TYPE_LABELS,
  type FoodType,
} from "../lib/api";

interface FoodTypeSelectorProps {
  value: FoodType[];
  onChange: (next: FoodType[]) => void;
}

export function FoodTypeSelector({ value, onChange }: FoodTypeSelectorProps) {
  const isJain = value.includes("jain");

  function toggleBase(type: (typeof BASE_FOOD_TYPES)[number]) {
    if (value.includes(type)) {
      const next = value.filter((item) => item !== type);
      if (next.length === 0) return;
      onChange(next);
    } else {
      const nextSet = new Set<FoodType>([...value, type]);
      onChange(BASE_FOOD_TYPES.filter((t) => nextSet.has(t)));
    }
  }

  function toggleJain() {
    if (isJain) {
      onChange(["veg"]);
    } else {
      onChange(["jain"]);
    }
  }

  const eggAllowed = !isJain && value.includes("egg");

  return (
    <div className="field">
      <label>Food preferences</label>

      <div style={{ display: "grid", gap: "0.6rem" }}>
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "0.5rem",
            cursor: "pointer",
            fontSize: "0.9rem",
            fontWeight: 600,
            color: "var(--text)",
            width: "fit-content",
          }}
        >
          <input
            type="checkbox"
            checked={isJain}
            onChange={toggleJain}
          />
          Jain only (strict Jain-friendly vegetarian)
        </label>

        {!isJain && (
          <div
            className="chip-group"
            role="group"
            aria-label="Food preferences"
          >
            {BASE_FOOD_TYPES.map((ft) => {
              const selected = value.includes(ft);
              return (
                <button
                  key={ft}
                  type="button"
                  className={`chip ${selected ? "selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => toggleBase(ft)}
                >
                  {FOOD_TYPE_LABELS[ft]}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <span className="muted" style={{ fontSize: "0.78rem" }}>
        {isJain
          ? "Only Jain-friendly vegetarian dishes are shown, and egg allergen is blocked. Uncheck Jain to choose Veg, Egg, or Non-veg."
          : eggAllowed
            ? "Pick any combination (at least one). Showing only the food types you selected."
            : "Pick any combination (at least one). Egg is not selected, so egg dishes and egg allergen are blocked."}
      </span>
    </div>
  );
}
