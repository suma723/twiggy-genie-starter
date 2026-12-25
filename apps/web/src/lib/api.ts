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

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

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

export interface WeatherSuggestionResponse {
  weather: {
    temperature_c: number;
    precipitation_mm: number;
    weather_code: number;
    condition: "rain" | "cold" | "hot" | "mild";
  } | null;
  suggestion: {
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    price: number;
    eta_minutes: number;
    spice_level: number;
    past_orders: number;
    reason: string;
    prompt: string;
  } | null;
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
  };
  if (!res.ok) {
    const err = new Error(
      data.message || `Request failed (${res.status})`,
    ) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data.error;
    throw err;
  }
  return data;
}
