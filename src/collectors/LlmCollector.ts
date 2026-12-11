import { randomUUID } from 'node:crypto';
import { redactSensitive } from '../redact.js';
import { TraceStore } from '../store/TraceStore.js';
import type { LlmResponseEvent, TokenUsage, TraceSpan } from '../types.js';

/** An adapter for the pricing engine; undefined means the model price is unknown. */
export type LlmCostCalculator = (model: string, usage: TokenUsage) => number | undefined;

function validUsage(value: TokenUsage | undefined): TokenUsage | undefined {
  if (!value || !Number.isSafeInteger(value.inputTokens) || value.inputTokens < 0
    || !Number.isSafeInteger(value.outputTokens) || value.outputTokens < 0) return undefined;
  if (value.cacheHitTokens !== undefined
    && (!Number.isSafeInteger(value.cacheHitTokens) || value.cacheHitTokens < 0
      || value.cacheHitTokens > value.inputTokens)) return undefined;
  return {
    inputTokens: value.inputTokens,
    outputTokens: value.outputTokens,
    ...(value.cacheHitTokens === undefined ? {} : { cacheHitTokens: value.cacheHitTokens }),
  };
}

/** Records completed LLM calls without requiring a live dsh runtime. */
export class LlmCollector {
  constructor(
    private readonly store: TraceStore,
    private readonly calculateCost: LlmCostCalculator,
    private readonly now: () => number = () => Date.now(),
  ) {}

  onResponse(event: LlmResponseEvent): void {
    try {
      const durationMs = Number.isFinite(event.durationMs) && event.durationMs >= 0
        ? event.durationMs : 0;
      const startedAt = Number.isFinite(event.startedAt) && (event.startedAt ?? -1) >= 0
        ? event.startedAt! : Math.max(0, this.now() - durationMs);
      const model = event.model || 'unknown-model';
      const usage = validUsage(event.usage);
      let costUsd: number | undefined;
      if (usage) {
        try {
          const calculated = this.calculateCost(model, usage);
          if (calculated !== undefined && Number.isFinite(calculated) && calculated >= 0) {
            costUsd = calculated;
          }
        } catch {
          // An unavailable pricing engine must not lose the trace or break the session.
        }
      }

      const span: TraceSpan = {
        spanId: randomUUID(),
        sessionId: event.sessionId?.trim() || 'unknown',
        turnIndex: Number.isSafeInteger(event.turnIndex) && (event.turnIndex ?? -1) >= 0
          ? event.turnIndex! : 0,
        kind: 'llm',
        name: String(redactSensitive(model)),
        startedAt,
        durationMs,
        status: event.status ?? (event.errorMessage ? 'error' : 'ok'),
        ...(usage === undefined ? {} : { usage }),
        ...(costUsd === undefined ? {} : { costUsd }),
        ...(event.errorMessage === undefined
          ? {} : { errorMessage: String(redactSensitive(event.errorMessage)) }),
      };
      this.store.recordSpan(span);
    } catch {
      // Profiler errors must never interrupt an LLM response hook.
    }
  }
}
