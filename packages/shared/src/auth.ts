import { z } from "zod";
import {
  AllergenSchema,
  CitySchema,
  DietSchema,
  FoodTypeSchema,
  type Allergen,
  type City,
  type Diet,
  type FoodType,
} from "./dataset.js";
import { isStrictValidEmail } from "./email.js";

export const CITY_BOUNDS: Record<
  City,
  {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    centerLat: number;
    centerLng: number;
  }
> = {
  Bengaluru: {
    minLat: 12.75,
    maxLat: 13.2,
    minLng: 77.35,
    maxLng: 77.85,
    centerLat: 12.968,
    centerLng: 77.587,
  },
  Mumbai: {
    minLat: 18.85,
    maxLat: 19.35,
    minLng: 72.7,
    maxLng: 73.1,
    centerLat: 19.059,
    centerLng: 72.878,
  },
  Delhi: {
    minLat: 28.4,
    maxLat: 28.9,
    minLng: 76.85,
    maxLng: 77.45,
    centerLat: 28.622,
    centerLng: 77.215,
  },
  Hyderabad: {
    minLat: 17.15,
    maxLat: 17.65,
    minLng: 78.2,
    maxLng: 78.75,
    centerLat: 17.389,
    centerLng: 78.48,
  },
  Chennai: {
    minLat: 12.8,
    maxLat: 13.3,
    minLng: 80.05,
    maxLng: 80.45,
    centerLat: 13.069,
    centerLng: 80.275,
  },
  Pune: {
    minLat: 18.3,
    maxLat: 18.75,
    minLng: 73.65,
    maxLng: 74.1,
    centerLat: 18.512,
    centerLng: 73.874,
  },
};

export function isPointWithinCity(city: City, lat: number, lng: number): boolean {
  const b = CITY_BOUNDS[city];
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= b.minLat &&
    lat <= b.maxLat &&
    lng >= b.minLng &&
    lng <= b.maxLng
  );
}

const CITY_LOOKUP: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  mumbai: "Mumbai",
  delhi: "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  pune: "Pune",
};

const ALLERGEN_LOOKUP: Record<string, Allergen> = {
  dairy: "dairy",
  milk: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  soybeans: "soy",
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  treenut: "tree_nut",
  treenuts: "tree_nut",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  shrimp: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
};

export const NormalizedCitySchema = z
  .string()
  .transform((raw, ctx): City => {
    const key = raw.trim().toLowerCase();
    const mapped = CITY_LOOKUP[key];
    if (!mapped) {
      ctx.addIssue({
        code: "custom",
        message: `Unsupported city "${raw.trim()}". Allowed: ${CitySchema.options.join(", ")} (Bangalore accepted for Bengaluru).`,
      });
      return z.NEVER;
    }
    return mapped;
  });

export const NormalizedAllergenSchema = z
  .string()
  .transform((raw, ctx): Allergen => {
    const key = raw.trim().toLowerCase().replace(/\s+/g, " ");
    const mapped = ALLERGEN_LOOKUP[key];
    if (!mapped) {
      ctx.addIssue({
        code: "custom",
        message: `Unknown allergen "${raw.trim()}". Allowed: ${AllergenSchema.options.join(", ")}.`,
      });
      return z.NEVER;
    }
    return mapped;
  });

export const NormalizedAllergenListSchema = z
  .array(NormalizedAllergenSchema)
  .transform((items) => Array.from(new Set(items)));

export const PositiveBudgetSchema = z
  .number({
    error: "Budget must be a positive number.",
  })
  .finite("Budget must be a finite positive number.")
  .positive("Budget must be greater than 0.")
  .int("Budget must be a whole number in rupees.");

export const DislikesSchema = z
  .array(z.string().trim().min(1).max(60))
  .max(50)
  .transform((items) => Array.from(new Set(items.map((s) => s.toLowerCase()))));

export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine(isStrictValidEmail, {
    message: "Enter a valid email address (for example, name@example.com).",
  });

export function getPasswordRequirementStatus(password: string) {
  return [
    { id: "length", label: "At least 8 characters", met: password.length >= 8 },
    { id: "uppercase", label: "An uppercase letter", met: /\p{Lu}/u.test(password) },
    { id: "lowercase", label: "A lowercase letter", met: /\p{Ll}/u.test(password) },
    { id: "number", label: "A number", met: /\p{N}/u.test(password) },
    { id: "special", label: "A special character", met: /[^\p{L}\p{N}\s]/u.test(password) },
  ] as const;
}

export const PasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(128)
  .superRefine((password, ctx) => {
    for (const requirement of getPasswordRequirementStatus(password).slice(1)) {
      if (!requirement.met) {
        ctx.addIssue({ code: "custom", message: `Password must include ${requirement.label.toLowerCase()}.` });
      }
    }
  });

const FOOD_TYPE_ORDER: readonly FoodType[] = ["veg", "egg", "nonveg", "jain"];

export const FoodTypesSchema = z
  .array(FoodTypeSchema)
  .min(1, "Select at least one food type.")
  .transform((items) => {
    const unique = new Set<FoodType>(items);
    return FOOD_TYPE_ORDER.filter((t) => unique.has(t));
  })
  .refine((items) => !(items.includes("jain") && items.length > 1), {
    message: "Jain cannot be combined with Veg, Egg, or Non-veg.",
  });

export function dietFromFoodTypes(foodTypes: readonly FoodType[]): Diet {
  if (foodTypes.includes("jain")) return "jain";
  if (foodTypes.includes("nonveg")) return "nonveg";
  if (foodTypes.includes("egg")) return "eggetarian";
  return "veg";
}

export function foodTypesFromDiet(diet: Diet): FoodType[] {
  switch (diet) {
    case "jain":
      return ["jain"];
    case "veg":
      return ["veg"];
    case "eggetarian":
      return ["veg", "egg"];
    case "nonveg":
      return ["veg", "egg", "nonveg"];
  }
}

export const SignupRequestSchema = z
  .object({
    email: EmailSchema,
    password: PasswordSchema,
    address: z.string().trim().max(300).optional().default(""),
    city: NormalizedCitySchema.optional().default("Bengaluru"),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    diet: DietSchema.optional().default("veg"),
    food_types: FoodTypesSchema.nullable().optional(),
    allergens: NormalizedAllergenListSchema.optional().default([]),
    dislikes: DislikesSchema.optional().default([]),
    default_budget: PositiveBudgetSchema.nullable().optional().default(null),
    suggestions_enabled: z.boolean().optional().default(true),
  })
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Provide both lat and lng together, or omit both.",
    path: ["lat"],
  });
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const ProfileSchema = z.object({
  user_id: z.string().uuid(),
  address: z.string(),
  city: CitySchema,
  lat: z.number(),
  lng: z.number(),
  diet: DietSchema,
  food_types: FoodTypesSchema.nullable().optional(),
  allergens: z.array(AllergenSchema),
  dislikes: z.array(z.string()),
  default_budget: z.number().int().positive().nullable(),
  suggestions_enabled: z.boolean(),
  updated_at: z.string(),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const UpdateProfileRequestSchema = z
  .object({
    address: z.string().trim().max(300).optional(),
    city: NormalizedCitySchema.optional(),
    lat: z.number().finite().min(-90).max(90).optional(),
    lng: z.number().finite().min(-180).max(180).optional(),
    diet: DietSchema.optional(),
    food_types: FoodTypesSchema.nullable().optional(),
    allergens: NormalizedAllergenListSchema.optional(),
    dislikes: DislikesSchema.optional(),
    default_budget: PositiveBudgetSchema.nullable().optional(),
    suggestions_enabled: z.boolean().optional(),
  })
  .refine((data) => (data.lat === undefined) === (data.lng === undefined), {
    message: "Provide both lat and lng together, or omit both.",
    path: ["lat"],
  });
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const CreateTokenRequestSchema = z.object({
  expires_in_hours: z.number().finite().positive().max(24 * 365).optional(),
});
export type CreateTokenRequest = z.infer<typeof CreateTokenRequestSchema>;

const EvalProfileFieldsSchema = z.object({
  diet: DietSchema,
  allergens: NormalizedAllergenListSchema.optional().default([]),
  city: NormalizedCitySchema,
  budget: PositiveBudgetSchema.optional(),
  default_budget: PositiveBudgetSchema.optional(),
});

export const EvalTokenRequestSchema = z.union([
  EvalProfileFieldsSchema.strict().transform((data) => ({
    diet: data.diet,
    allergens: data.allergens,
    city: data.city,
    budget: data.budget ?? data.default_budget ?? null,
  })),
  z
    .object({
      profile: EvalProfileFieldsSchema.strict(),
    })
    .strict()
    .transform((wrapped) => ({
      diet: wrapped.profile.diet,
      allergens: wrapped.profile.allergens,
      city: wrapped.profile.city,
      budget: wrapped.profile.budget ?? wrapped.profile.default_budget ?? null,
    })),
]);
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;
