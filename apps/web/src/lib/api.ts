export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, "") ||
  "http://localhost:3001";

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export type CityName = (typeof CITIES)[number];

export const CITY_BOUNDS: Record<
  CityName,
  {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
    centerLat: number;
    centerLng: number;
  }
> = {
  Bengaluru: { minLat: 12.75, maxLat: 13.2, minLng: 77.35, maxLng: 77.85, centerLat: 12.968, centerLng: 77.587 },
  Mumbai: { minLat: 18.85, maxLat: 19.35, minLng: 72.7, maxLng: 73.1, centerLat: 19.059, centerLng: 72.878 },
  Delhi: { minLat: 28.4, maxLat: 28.9, minLng: 76.85, maxLng: 77.45, centerLat: 28.622, centerLng: 77.215 },
  Hyderabad: { minLat: 17.15, maxLat: 17.65, minLng: 78.2, maxLng: 78.75, centerLat: 17.389, centerLng: 78.48 },
  Chennai: { minLat: 12.8, maxLat: 13.3, minLng: 80.05, maxLng: 80.45, centerLat: 13.069, centerLng: 80.275 },
  Pune: { minLat: 18.3, maxLat: 18.75, minLng: 73.65, maxLng: 74.1, centerLat: 18.512, centerLng: 73.874 },
};

export function isPointWithinCity(city: string, lat: number, lng: number): boolean {
  const b = CITY_BOUNDS[city as CityName];
  if (!b) return false;
  return lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng;
}

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const BASE_FOOD_TYPES = ["veg", "egg", "nonveg"] as const;
export const FOOD_TYPES = ["veg", "egg", "nonveg", "jain"] as const;
export type FoodType = (typeof FOOD_TYPES)[number];

export const FOOD_TYPE_LABELS: Record<FoodType, string> = {
  veg: "Veg",
  egg: "Egg",
  nonveg: "Non-veg",
  jain: "Jain",
};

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

export function formatFoodPreference(
  profile: Pick<Profile, "diet" | "food_types">,
): string {
  if (profile.food_types && profile.food_types.length > 0) {
    return profile.food_types.map((t) => FOOD_TYPE_LABELS[t]).join(" + ");
  }
  return profile.diet;
}

export const ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export interface Profile {
  user_id: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  food_types?: FoodType[] | null;
  allergens: string[];
  dislikes: string[];
  default_budget: number | null;
  suggestions_enabled: boolean;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  created_at: string;
}

export interface ApiTokenMeta {
  id: string;
  expires_at: string | null;
  created_at: string;
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartData {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: CartItem[];
  total: number;
  eta_minutes: number | null;
  excluded_allergens: string[];
}

export interface OrderItem {
  dish_id: string;
  name: string;
  veg_type?: "veg" | "egg" | "nonveg";
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface OrderSummary {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status:
    | "PLACED"
    | "ACCEPTED"
    | "PREPARING"
    | "OUT_FOR_DELIVERY"
    | "DELIVERED"
    | "CANCELLED";
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  eta_minutes: number;
  items: OrderItem[];
}

export interface UsualSuggestionResponse {
  usual: {
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    cuisine: string;
    price: number;
    last_price: number;
    price_changed: boolean;
    price_diff: number;
    eta_minutes: number;
    order_count: number;
    score: number;
    last_ordered_at: string;
    reason: string;
    prompt: string;
  } | null;
}

export interface SuggestionDish {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  veg_type?: "veg" | "egg" | "nonveg";
  price: number;
  eta_minutes: number;
  spice_level: number;
  past_orders: number;
  reason: string;
  prompt: string;
}

export interface WeatherSuggestionResponse {
  weather: {
    temperature_c: number;
    precipitation_mm: number;
    weather_code: number;
    condition: "rain" | "cold" | "hot" | "mild";
  } | null;
  suggestion: SuggestionDish | null;
}

export interface FoodSuggestionResponse {
  suggestion: SuggestionDish | null;
}

export function shortOrderNumber(orderId: string): string {
  return `#${orderId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

const UUID_DISPLAY_REGEX =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function cleanDisplayText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, (block) =>
      block.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/\n?```$/, ""),
    )
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, "$1")
    .replace(/(?<!_)_([^_\n]+)_(?!_)/g, "$1")
    .replace(/^\s*\*\s+/gm, "- ")
    .replace(/\*/g, "")
    .replace(/`/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(UUID_DISPLAY_REGEX, (m) => `#${m.slice(0, 8).toUpperCase()}`);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
    suggestion?: string;
  };
  if (!res.ok) {
    const err = new Error(
      data.message || `Request failed (${res.status})`,
    ) as Error & { status?: number; code?: string; suggestion?: string };
    err.status = res.status;
    err.code = data.error;
    if (typeof data.suggestion === "string") {
      err.suggestion = data.suggestion;
    }
    throw err;
  }
  return data;
}
