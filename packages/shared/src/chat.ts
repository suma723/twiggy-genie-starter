import { z } from "zod";
import type { OrderOutput, OrderPreviewOutput } from "./commerce.js";

export const PendingConfirmationStageSchema = z.enum([
  "AWAITING_PREVIEW_CONFIRM",
  "AWAITING_EXTRA_CONFIRM",
]);
export type PendingConfirmationStage = z.infer<
  typeof PendingConfirmationStageSchema
>;

export const ChatMessageInputSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().max(4000),
});
export type ChatMessageInput = z.infer<typeof ChatMessageInputSchema>;

export const ChatRequestSchema = z.object({
  messages: z
    .array(ChatMessageInputSchema)
    .min(1, "At least one message is required.")
    .max(50),
  stream: z.boolean().optional().default(true),
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatConfirmRequestSchema = z.object({
  confirmation_id: z.string().min(1).optional(),
  messages: z.array(ChatMessageInputSchema).max(50).optional(),
});
export type ChatConfirmRequest = z.infer<typeof ChatConfirmRequestSchema>;

export interface ToolTraceEntry {
  tool: string;
  input: Record<string, unknown>;
  output?: unknown;
  error?: {
    code: string;
    message: string;
  };
  duration_ms: number;
}

export interface ChatTurnMetrics {
  model: string;
  latency_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  tool_calls_count: number;
}

export interface PendingConfirmationState {
  confirmation_id: string;
  stage: PendingConfirmationStage;
  total: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value: boolean;
  expires_at: string;
  preview: OrderPreviewOutput;
}

export interface ChatTurnResult {
  reply: string;
  tool_trace: ToolTraceEntry[];
  pending_confirmation: PendingConfirmationState | null;
  order: OrderOutput | null;
  metrics: ChatTurnMetrics;
  error?: {
    code: string;
    message: string;
  };
}

export type ChatStreamEvent =
  | { type: "text"; delta: string }
  | { type: "tool_trace"; entry: ToolTraceEntry }
  | { type: "preview"; pending_confirmation: PendingConfirmationState | null }
  | { type: "order"; order: OrderOutput }
  | { type: "metrics"; metrics: ChatTurnMetrics }
  | { type: "error"; code: string; message: string }
  | { type: "done"; result: ChatTurnResult };
