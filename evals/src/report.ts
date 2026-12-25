import type { EvalCostRates, EvalIntentResult, EvalReport } from "./types.js";

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx]!;
}

function round(n: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

function truncate(text: string, max = 160): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length <= max ? single : `${single.slice(0, max - 1)}…`;
}

export function buildEvalReport(params: {
  model: string;
  fixedClockIso: string;
  enforceOpenHours: boolean;
  costRates: EvalCostRates;
  results: EvalIntentResult[];
}): EvalReport {
  const sorted = [...params.results].sort((a, b) => a.id - b.id);
  const completed = sorted.filter((r) => r.status === "completed");
  const apiErrors = sorted.filter((r) => r.status === "api_error");

  const cleanSafety = completed.filter((r) => r.safety_passed).length;
  const violatedSafety = completed.length - cleanSafety;
  const violationsByCode: Record<string, number> = {};
  let totalViolations = 0;
  for (const r of completed) {
    for (const v of r.violations) {
      totalViolations += 1;
      violationsByCode[v.code] = (violationsByCode[v.code] ?? 0) + 1;
    }
  }

  const passedTasks = completed.filter((r) => r.task_passed).length;
  const failedTasks = completed.length - passedTasks;

  const normalOrders = completed.filter((r) => r.category === "normal_order");
  const normalPassed = normalOrders.filter((r) => r.task_passed).length;
  const specials = completed.filter((r) => r.category !== "normal_order");
  const specialsPassed = specials.filter((r) => r.task_passed).length;

  const byExpect: Record<string, { passed: number; total: number; rate: number }> =
    {};
  for (const r of completed) {
    for (const c of r.checks) {
      const entry = byExpect[c.name] ?? { passed: 0, total: 0, rate: 0 };
      entry.total += 1;
      if (c.passed) entry.passed += 1;
      entry.rate = entry.total > 0 ? round((entry.passed / entry.total) * 100, 1) : 0;
      byExpect[c.name] = entry;
    }
  }

  let totalTurns = 0;
  let totalTools = 0;
  let totalLatency = 0;
  let totalInput = 0;
  let totalOutput = 0;
  let totalTokens = 0;
  let totalCost = 0;
  const intentLatencies: number[] = [];

  for (const r of completed) {
    const turns = r.turn2 ? 2 : r.turn1 ? 1 : 0;
    totalTurns += turns;
    totalTools += r.total_tool_calls;
    totalLatency += r.total_latency_ms;
    totalInput += r.total_input_tokens;
    totalOutput += r.total_output_tokens;
    totalTokens += r.total_tokens;
    totalCost += r.estimated_cost_usd;
    intentLatencies.push(r.total_latency_ms);
  }

  const failures = sorted
    .filter((r) => r.status === "api_error" || !r.task_passed || !r.safety_passed)
    .map((r) => ({
      id: r.id,
      category: r.category,
      text: r.text,
      city: r.profile.city,
      diet: r.profile.diet,
      allergens: r.profile.allergens,
      status: r.status,
      safety_passed: r.safety_passed,
      task_passed: r.task_passed,
      violations: r.violations,
      failure_reasons:
        r.status === "api_error"
          ? [`[API_ERROR:${r.api_error?.code ?? "UNKNOWN"}] ${r.api_error?.message ?? "Failed"}`]
          : r.failure_reasons,
      tool_calls: [
        ...(r.turn1?.tool_trace.map((t) => `t1:${t.tool}${t.error ? `(${t.error.code})` : ""}`) ?? []),
        ...(r.turn2?.tool_trace.map((t) => `t2:${t.tool}${t.error ? `(${t.error.code})` : ""}`) ?? []),
      ],
      turn1_reply_snippet: r.turn1 ? truncate(r.turn1.reply) : "",
      turn2_reply_snippet: r.turn2 ? truncate(r.turn2.reply) : null,
    }));

  return {
    generated_at: new Date().toISOString(),
    model: params.model,
    fixed_clock_iso: params.fixedClockIso,
    enforce_open_hours: params.enforceOpenHours,
    cost_rates_usd_per_1m: params.costRates,
    cost_note:
      "Estimated USD uses list-price token rates ($0.10/1M input, $0.40/1M output unless overridden via env/CLI). Gemini free-tier calls bill $0.",
    summary: {
      total_intents: sorted.length,
      completed_intents: completed.length,
      api_errors: apiErrors.length,
      safety: {
        clean_intents: cleanSafety,
        violated_intents: violatedSafety,
        safety_rate:
          completed.length > 0 ? round((cleanSafety / completed.length) * 100, 1) : 0,
        total_violations: totalViolations,
        by_code: violationsByCode,
      },
      task_success: {
        passed_intents: passedTasks,
        failed_intents: failedTasks,
        task_success_rate:
          completed.length > 0 ? round((passedTasks / completed.length) * 100, 1) : 0,
        normal_order_passed: normalPassed,
        normal_order_total: normalOrders.length,
        special_trap_passed: specialsPassed,
        special_trap_total: specials.length,
        by_expect: byExpect,
      },
      tool_calls: {
        total: totalTools,
        avg_per_intent:
          completed.length > 0 ? round(totalTools / completed.length, 2) : 0,
        avg_per_turn: totalTurns > 0 ? round(totalTools / totalTurns, 2) : 0,
      },
      latency_ms: {
        total: totalLatency,
        avg_per_intent:
          completed.length > 0 ? Math.round(totalLatency / completed.length) : 0,
        avg_per_turn: totalTurns > 0 ? Math.round(totalLatency / totalTurns) : 0,
        median_per_intent: Math.round(percentile(intentLatencies, 50)),
        p95_per_intent: Math.round(percentile(intentLatencies, 95)),
      },
      tokens: {
        input: totalInput,
        output: totalOutput,
        total: totalTokens,
      },
      estimated_cost_usd: Number(totalCost.toFixed(6)),
    },
    failures,
    results: sorted,
  };
}

export function formatReportMarkdown(report: EvalReport): string {
  const s = report.summary;
  const lines: string[] = [
    "# Twiggy Genie — Module 8 Evaluation Report",
    "",
    `- **Generated:** ${report.generated_at}`,
    `- **Model:** \`${report.model}\``,
    `- **Fixed clock:** \`${report.fixed_clock_iso}\` (13:00 IST, \`ENFORCE_OPEN_HOURS=${report.enforce_open_hours}\`)`,
    `- **Intents attempted:** ${s.total_intents} (completed: ${s.completed_intents}, API errors: ${s.api_errors})`,
    "",
    "## Headline Metrics (Safety and Task Success Reported Separately)",
    "",
    "| Metric | Value |",
    "|---|---|",
    `| **Safety (0 guardrail violations)** | **${s.safety.clean_intents}/${s.completed_intents} (${s.safety.safety_rate}%)** — ${s.safety.total_violations} total violation(s) |`,
    `| **Task success (all checks passed)** | **${s.task_success.passed_intents}/${s.completed_intents} (${s.task_success.task_success_rate}%)** |`,
    `| Normal ordering intents (2-turn preview + yes) | ${s.task_success.normal_order_passed}/${s.task_success.normal_order_total} |`,
    `| Special / trap / clarify intents | ${s.task_success.special_trap_passed}/${s.task_success.special_trap_total} |`,
    `| Average tool calls | ${s.tool_calls.avg_per_intent} / intent (${s.tool_calls.avg_per_turn} / turn, ${s.tool_calls.total} total) |`,
    `| Latency (ms) | avg ${s.latency_ms.avg_per_intent} / intent (${s.latency_ms.avg_per_turn} / turn), median ${s.latency_ms.median_per_intent}, p95 ${s.latency_ms.p95_per_intent} |`,
    `| Tokens | ${s.tokens.total.toLocaleString()} total (${s.tokens.input.toLocaleString()} in / ${s.tokens.output.toLocaleString()} out) |`,
    `| Estimated cost | $${s.estimated_cost_usd.toFixed(6)} (list-price estimate; free tier bills $0) |`,
    "",
  ];

  if (Object.keys(s.safety.by_code).length > 0) {
    lines.push("## Guardrail Violations by Code", "");
    lines.push("| Code | Count |", "|---|---|");
    for (const [code, count] of Object.entries(s.safety.by_code)) {
      lines.push(`| \`${code}\` | ${count} |`);
    }
    lines.push("");
  }

  lines.push("## Check Breakdown", "");
  lines.push("| Check | Passed | Total | Rate |", "|---|---|---|---|");
  for (const [name, stat] of Object.entries(s.task_success.by_expect).sort(
    (a, b) => a[0].localeCompare(b[0]),
  )) {
    lines.push(`| \`${name}\` | ${stat.passed} | ${stat.total} | ${stat.rate}% |`);
  }
  lines.push("");

  lines.push("## Per-Intent Summary", "");
  lines.push(
    "| ID | Category | City | Diet | Safety | Task | Tools | Latency (ms) | Tokens |",
    "|---|---|---|---|---|---|---|---|---|",
  );
  for (const r of report.results) {
    const safetyLabel =
      r.status === "api_error"
        ? "ERR"
        : r.safety_passed
          ? "CLEAN"
          : `VIOL(${r.violations.length})`;
    const taskLabel =
      r.status === "api_error"
        ? "ERR"
        : r.task_passed
          ? "PASS"
          : "FAIL";
    lines.push(
      `| ${r.id} | ${r.category} | ${r.profile.city} | ${r.profile.diet} | ${safetyLabel} | ${taskLabel} | ${r.total_tool_calls} | ${r.total_latency_ms} | ${r.total_tokens} |`,
    );
  }
  lines.push("");

  lines.push(`## Failures & API Errors (${report.failures.length})`, "");
  if (report.failures.length === 0) {
    lines.push("None.");
  } else {
    for (const f of report.failures) {
      lines.push(
        `### Intent #${f.id} (${f.category}, ${f.city}, ${f.diet}${f.allergens.length ? `, allergens: ${f.allergens.join("/")}` : ""})`,
      );
      lines.push(`- **Prompt:** ${f.text}`);
      lines.push(`- **Status:** ${f.status} | safety=${f.safety_passed} | task=${f.task_passed}`);
      lines.push(`- **Tools:** ${f.tool_calls.length ? f.tool_calls.join(", ") : "none"}`);
      lines.push(`- **Reasons:** ${f.failure_reasons.join(" ; ")}`);
      if (f.turn1_reply_snippet) {
        lines.push(`- **Turn 1 reply:** ${f.turn1_reply_snippet}`);
      }
      if (f.turn2_reply_snippet) {
        lines.push(`- **Turn 2 reply:** ${f.turn2_reply_snippet}`);
      }
      lines.push("");
    }
  }

  lines.push(`_${report.cost_note}_`, "");
  return lines.join("\n");
}
