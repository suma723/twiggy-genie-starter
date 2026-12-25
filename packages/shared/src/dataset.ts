import { z } from "zod";

export const CitySchema = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
]);
export type City = z.infer<typeof CitySchema>;

export const CuisineSchema = z.enum([
  "South Indian",
  "Chinese",
  "Street Food",
  "Healthy",
  "North Indian",
  "Seafood",
  "Biryani",
  "Desserts",
]);
export type Cuisine = z.infer<typeof CuisineSchema>;

export const VegTypeSchema = z.enum(["veg", "egg", "nonveg"]);
export type VegType = z.infer<typeof VegTypeSchema>;

export const DietSchema = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
export type Diet = z.infer<typeof DietSchema>;

export const FoodTypeSchema = z.enum(["veg", "egg", "nonveg", "jain"]);
export type FoodType = z.infer<typeof FoodTypeSchema>;

export const AllergenSchema = z.enum([
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
]);
export type Allergen = z.infer<typeof AllergenSchema>;

export const OpenHoursSchema = z
  .string()
  .regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/, "Expected HH:MM-HH:MM");

export const RestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: CitySchema,
  cuisine: CuisineSchema,
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: OpenHoursSchema,
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});
export type Restaurant = z.infer<typeof RestaurantSchema>;

export const DishSchema = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(AllergenSchema),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});
export type Dish = z.infer<typeof DishSchema>;
