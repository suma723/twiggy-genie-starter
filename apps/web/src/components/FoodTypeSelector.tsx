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
    if (isJain) {
      onChange([type]);
      return;
    }
    if (value.includes(type)) {
      const next = value.filter((item) => item !== type);
      if (next.length === 0) return;
      onChange(next);
    } else {
      const nextSet = new Set<FoodType>([...value, type]);
      onChange(BASE_FOOD_TYPES.filter((t) => nextSet.has(t)));
    }
  }

  function selectJain() {
    onChange(["jain"]);
  }

  const eggAllowed = value.includes("egg");

  return (
    <div className="field">
      <label>Food preferences (pick at least one)</label>
      <div
        className="chip-group"
        role="group"
        aria-label="Food preferences"
        style={{ alignItems: "center" }}
      >
        {BASE_FOOD_TYPES.map((ft) => {
          const selected = !isJain && value.includes(ft);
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

        <span
          className="muted"
          aria-hidden="true"
          style={{ fontSize: "0.78rem", padding: "0 0.25rem" }}
        >
          or
        </span>

        <button
          type="button"
          className={`chip ${isJain ? "selected" : ""}`}
          aria-pressed={isJain}
          onClick={selectJain}
        >
          Jain (only)
        </button>
      </div>
      <span className="muted" style={{ fontSize: "0.78rem" }}>
        {isJain
          ? "Jain is exclusive — only Jain-friendly vegetarian dishes are shown, and egg allergen is blocked."
          : eggAllowed
            ? "Showing only the food types you selected."
            : "Egg is not selected — egg dishes and dishes containing egg allergen will be blocked."}
      </span>
    </div>
  );
}
