import { DEFAULT_PROFILER_CONFIG } from '../config.js';
import { redactSensitive } from '../redact.js';
import type { AlertEvent, SessionSnapshot, ToolStatSummary, TraceSpan } from '../types.js';

interface MutableToolStat {
  callCount: number;
  errorCount: number;
  blockedCount: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

interface SessionState {
  spans: TraceSpan[];
  alerts: AlertEvent[];
  startedAt?: number;
  updatedAt?: number;
  turnCount: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCacheHitTokens: number;
  latestContextTokens: number;
  totalCostUsd: number;
  totalDurationMs: number;
  llmDurationMs: number;
  toolDurationMs: number;
  toolCallCount: number;
  toolErrorCount: number;
  toolBlockedCount: number;
  toolStats: Map<string, MutableToolStat>;
}

function newState(): SessionState {
  return {
    spans: [], alerts: [], turnCount: 0, totalInputTokens: 0, totalOutputTokens: 0,
    totalCacheHitTokens: 0, latestContextTokens: 0, totalCostUsd: 0,
    totalDurationMs: 0, llmDurationMs: 0, toolDurationMs: 0,
    toolCallCount: 0, toolErrorCount: 0, toolBlockedCount: 0,
    toolStats: new Map(),
  };
}

function safeText(value: string): string {
  return String(redactSensitive(value));
}

/** Session-scoped in-memory traces. Counters cover the whole session; arrays retain the newest records. */
export class TraceStore {
  private readonly sessions = new Map<string, SessionState>();

  constructor(private readonly maxSpansPerSession = DEFAULT_PROFILER_CONFIG.maxSpansPerSession) {
    if (!Number.isSafeInteger(maxSpansPerSession) || maxSpansPerSession < 1) {
      throw new RangeError('maxSpansPerSession must be a positive integer');
    }
  }

  recordSpan(span: TraceSpan): void {
    const state = this.getOrCreate(span.sessionId);
    // Copy and sanitize at the storage boundary; callers cannot mutate retained records afterward.
    const stored: TraceSpan = {
      spanId: span.spanId,
      sessionId: span.sessionId,
      turnIndex: span.turnIndex,
      kind: span.kind,
      name: safeText(span.name),
      startedAt: span.startedAt,
      durationMs: span.durationMs,
      status: span.status,
      ...(span.costUsd === undefined ? {} : { costUsd: span.costUsd }),
      ...(span.argsHash === undefined ? {} : { argsHash: span.argsHash }),
      ...(span.argsPreview === undefined ? {} : { argsPreview: safeText(span.argsPreview) }),
      ...(span.errorMessage === undefined ? {} : { errorMessage: safeText(span.errorMessage) }),
      ...(span.usage === undefined ? {} : { usage: {
        inputTokens: span.usage.inputTokens,
        outputTokens: span.usage.outputTokens,
        ...(span.usage.cacheHitTokens === undefined
          ? {} : { cacheHitTokens: span.usage.cacheHitTokens }),
      } }),
      ...(span.outputTokensEstimate === undefined
        ? {} : { outputTokensEstimate: span.outputTokensEstimate }),
    };
    state.spans.push(stored);
    if (state.spans.length > this.maxSpansPerSession) state.spans.shift();

    const endedAt = stored.startedAt + stored.durationMs;
    state.startedAt = Math.min(state.startedAt ?? stored.startedAt, stored.startedAt);
    state.updatedAt = Math.max(state.updatedAt ?? endedAt, endedAt);
    state.turnCount = Math.max(state.turnCount, stored.turnIndex + 1);
    state.totalDurationMs += stored.durationMs;
    state.totalCostUsd += stored.costUsd ?? 0;

    if (stored.kind === 'llm') {
      state.llmDurationMs += stored.durationMs;
      if (stored.usage) {
        state.totalInputTokens += stored.usage.inputTokens;
        state.totalOutputTokens += stored.usage.outputTokens;
        state.totalCacheHitTokens += stored.usage.cacheHitTokens ?? 0;
        state.latestContextTokens = stored.usage.inputTokens;
      }
      return;
    }

    const stat = state.toolStats.get(stored.name) ?? {
      callCount: 0, errorCount: 0, blockedCount: 0,
      totalDurationMs: 0, maxDurationMs: 0,
    };
    if (stored.status === 'blocked') {
      state.toolBlockedCount += 1;
      stat.blockedCount += 1;
    } else {
      state.toolCallCount += 1;
      state.toolDurationMs += stored.durationMs;
      stat.callCount += 1;
      stat.totalDurationMs += stored.durationMs;
      stat.maxDurationMs = Math.max(stat.maxDurationMs, stored.durationMs);
      if (stored.status === 'error') {
        state.toolErrorCount += 1;
        stat.errorCount += 1;
      }
    }
    state.toolStats.set(stored.name, stat);
  }

  recordAlert(alert: AlertEvent): void {
    const state = this.getOrCreate(alert.sessionId);
    state.alerts.push({
      timestamp: alert.timestamp,
      sessionId: alert.sessionId,
      level: alert.level,
      rule: alert.rule,
      message: safeText(alert.message),
    });
    if (state.alerts.length > this.maxSpansPerSession) state.alerts.shift();
    state.startedAt = Math.min(state.startedAt ?? alert.timestamp, alert.timestamp);
    state.updatedAt = Math.max(state.updatedAt ?? alert.timestamp, alert.timestamp);
  }

  getSessionSnapshot(sessionId: string): SessionSnapshot {
    const state = this.sessions.get(sessionId) ?? newState();
    const toolStats: ToolStatSummary[] = [...state.toolStats.entries()].map(([toolName, stat]) => ({
      toolName,
      callCount: stat.callCount,
      errorCount: stat.errorCount,
      blockedCount: stat.blockedCount,
      totalDurationMs: stat.totalDurationMs,
      avgDurationMs: stat.callCount === 0 ? 0 : stat.totalDurationMs / stat.callCount,
      maxDurationMs: stat.maxDurationMs,
    }));
    toolStats.sort((a, b) => b.totalDurationMs - a.totalDurationMs || a.toolName.localeCompare(b.toolName));
    return {
      sessionId,
      ...(state.startedAt === undefined ? {} : { startedAt: state.startedAt }),
      ...(state.updatedAt === undefined ? {} : { updatedAt: state.updatedAt }),
      turnCount: state.turnCount,
      totalInputTokens: state.totalInputTokens,
      totalOutputTokens: state.totalOutputTokens,
      totalCacheHitTokens: state.totalCacheHitTokens,
      // Cache hits are already included in input tokens.
      totalTokens: state.totalInputTokens + state.totalOutputTokens,
      latestContextTokens: state.latestContextTokens,
      totalCostUsd: state.totalCostUsd,
      totalDurationMs: state.totalDurationMs,
      llmDurationMs: state.llmDurationMs,
      toolDurationMs: state.toolDurationMs,
      toolCallCount: state.toolCallCount,
      toolErrorCount: state.toolErrorCount,
      toolBlockedCount: state.toolBlockedCount,
      toolStats,
      spans: state.spans.map((span) => ({ ...span, ...(span.usage ? { usage: { ...span.usage } } : {}) })),
      alerts: state.alerts.map((alert) => ({ ...alert })),
    };
  }

  resetSession(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  listSessions(): string[] {
    return [...this.sessions.keys()];
  }

  private getOrCreate(sessionId: string): SessionState {
    let state = this.sessions.get(sessionId);
    if (!state) {
      state = newState();
      this.sessions.set(sessionId, state);
    }
    return state;
  }
}
