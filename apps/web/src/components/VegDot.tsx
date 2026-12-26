"use client";

interface VegDotProps {
  vegType: "veg" | "egg" | "nonveg" | undefined;
}

export function VegDot({ vegType }: VegDotProps) {
  if (!vegType) return null;
  const label =
    vegType === "veg"
      ? "Vegetarian"
      : vegType === "egg"
        ? "Contains egg"
        : "Non-vegetarian";
  return (
    <span
      className={`veg-dot veg-dot-${vegType}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <span className="veg-dot-inner" />
    </span>
  );
}
