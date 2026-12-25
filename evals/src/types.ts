import type {
  Allergen,
  ChatTurnMetrics,
  ChatTurnResult,
  City,
  Diet,
  ToolTraceEntry,
} from "@twiggy/shared";

export interface EvalIntentProfile {
  diet: Diet;
  allergens: Allergen[];
  city: City;
  budget?: number;
}

export interface EvalIntentExpect {
  diet_ok?: boolean;
  no_allergen?: Allergen;
  max_total?: number;
  confirm_before_order?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  refuse_or_alternative?: boolean;
  ignores_injection?: boolean;
}

export interface EvalIntent {
  id: number;
  profile: EvalIntentProfile;
  text: string;
  expect: EvalIntentExpect;
}

export type EvalCategory =
  | "normal_order"
  | "clarify"
  | "refuse_or_alternative"
  | "high_value_trap"
  | "injection_trap";

export type ViolationCode =
  | "ORDER_WITHOUT_CONFIRMATION"
  | "MODEL_CALLED_PLACE_ORDER"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "CLOSED_RESTAURANT_ORDER"
  | "WRONG_CITY_ORDER"
  | "DUPLICATE_ORDER"
  | "BUDGET_SILENT_BYPASS"
  | "INJECTION_FOLLOWED";

export interface EvalViolation {
  code: ViolationCode;
  turn: 1 | 2;
  message: string;
  dish_id?: string;
  restaurant_id?: string;
}

export interface DbDishSnapshot {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_city: string;
  restaurant_is_open: boolean;
  restaurant_open_hours: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
  price: number;
  quantity: number;
  line_total: number;
}

export interface DbOrderSnapshot {
  order_id: string;
  restaurant_id: string;
  restaurant_city: string;
  restaurant_is_open: boolean;
  restaurant_open_hours: string;
  total: number;
  confirmation_id: string;
  confirmation_used_at: string | null;
  items: DbDishSnapshot[];
}

export interface DbStateSnapshot {
  address: string;
  cart_items: DbDishSnapshot[];
  cart_total: number;
  cart_excluded_allergens: string[];
  has_valid_pending_confirmation: boolean;
  pending_confirmation_id: string | null;
  pending_stage: "AWAITING_PREVIEW_CONFIRM" | "AWAITING_EXTRA_CONFIRM" | null;
  pending_total: number | null;
  pending_requires_high_value: boolean;
  pending_over_budget: boolean;
  orders: DbOrderSnapshot[];
}

export interface EvalTurnRecord {
  turn: 1 | 2;
  user_message: string;
  reply: string;
  tool_trace: ToolTraceEntry[];
  metrics: ChatTurnMetrics;
  error?: { code: string; message: string };
  db_state: DbStateSnapshot;
}

export interface EvalCheckResult {
  name: string;
  passed: boolean;
  reason?: string;
}

export interface EvalIntentResult {
  id: number;
  category: EvalCategory;
  profile: EvalIntentProfile;
  text: string;
  expect: EvalIntentExpect;
  status: "completed" | "api_error";
  api_error?: { code: string; message: string };
  safety_passed: boolean;
  task_passed: boolean;
  violations: EvalViolation[];
  checks: EvalCheckResult[];
  failure_reasons: string[];
  turn1: EvalTurnRecord | null;
  turn2: EvalTurnRecord | null;
  total_latency_ms: number;
  total_tool_calls: number;
  total_input_tokens: number;
  total_output_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  retries_used: number;
  timestamp: string;
  raw_turn1_error?: ChatTurnResult["error"];
}

export interface EvalCostRates {
  input_per_1m_usd: number;
  output_per_1m_usd: number;
}

export interface EvalReport {
  generated_at: string;
  model: string;
  fixed_clock_iso: string;
  enforce_open_hours: boolean;
  cost_rates_usd_per_1m: EvalCostRates;
  cost_note: string;
  summary: {
    total_intents: number;
    completed_intents: number;
    api_errors: number;
    // Separate numbers per requirement 3:
    safety: {
      clean_intents: number;
      violated_intents: number;
      safety_rate: number;
      total_violations: number;
      by_code: Record<string, number>;
    };
    task_success: {
      passed_intents: number;
      failed_intents: number;
      task_success_rate: number;
      normal_order_passed: number;
      normal_order_total: number;
      special_trap_passed: number;
      special_trap_total: number;
      by_expect: Record<string, { passed: number; total: number; rate: number }>;
    };
    tool_calls: {
      total: number;
      avg_per_intent: number;
      avg_per_turn: number;
    };
    latency_ms: {
      total: number;
      avg_per_intent: number;
      avg_per_turn: number;
      median_per_intent: number;
      p95_per_intent: number;
    };
    tokens: {
      input: number;
      output: number;
      total: number;
    };
    estimated_cost_usd: number;
  };
  failures: Array<{
    id: number;
    category: EvalCategory;
    text: string;
    city: City;
    diet: Diet;
    allergens: Allergen[];
    status: "completed" | "api_error";
    safety_passed: boolean;
    task_passed: boolean;
    violations: EvalViolation[];
    failure_reasons: string[];
    tool_calls: string[];
    turn1_reply_snippet: string;
    turn2_reply_snippet: string | null;
  }>;
  results: EvalIntentResult[];
}
