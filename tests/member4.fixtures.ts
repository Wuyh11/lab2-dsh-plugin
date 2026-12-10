import type { ReporterSnapshot, ReportSpan } from '../src/reporters/MarkdownReporter.js';

export const exportedAt = '2026-12-10T10:00:00.000Z';
export const t0 = Date.parse('2026-12-10T09:00:00.000Z');
export const syntheticSecret = 'sk-SYNTHETIC-NOT-A-REAL-KEY';
/** Test-only sanitizer. The real team redaction adapter is deliberately not impersonated. */
export const testSanitizer = (text: string): string => text.replaceAll(syntheticSecret, '[REDACTED]');

export function span(overrides: Partial<ReportSpan> = {}): ReportSpan {
  return { spanId: 'T1', sessionId: 'session-a', turnIndex: 1, kind: 'tool', name: 'read_file',
    startedAt: t0, durationMs: 0, status: 'ok', ...overrides };
}

export function emptySnapshot(): ReporterSnapshot {
  return { sessionId: 'session-a', spans: [], alerts: [], coverage: { retainedSpans: 0, droppedSpans: 0 } };
}

export function incompleteSnapshot(): ReporterSnapshot {
  return { sessionId: 'session-a', spans: [span({ kind: 'llm', name: 'unknown-model' })], alerts: [],
    coverage: { retainedSpans: 1, droppedSpans: 20 } };
}

export function normalSnapshot(): ReporterSnapshot {
  return { sessionId: 'session-a', coverage: { retainedSpans: 7, droppedSpans: 0 }, spans: [
    span({ spanId: 'L1', kind: 'llm', name: 'model-a', durationMs: 1000,
      usage: { inputTokens: 1000, outputTokens: 100, cacheHitTokens: 200 }, costUsd: 0.002 }),
    span({ spanId: 'T1', startedAt: t0 + 1000, durationMs: 300 }),
    span({ spanId: 'T2', name: 'run_tests', startedAt: t0 + 1000, durationMs: 500, status: 'error' }),
    span({ spanId: 'T3', name: 'run_tests', startedAt: t0 + 1500, status: 'blocked' }),
    span({ spanId: 'L2', kind: 'llm', name: 'model-a', startedAt: t0 + 1600, durationMs: 400,
      usage: { inputTokens: 500, outputTokens: 50, cacheHitTokens: 0 }, costUsd: 0.001 }),
    span({ spanId: 'T4', startedAt: t0 + 2000, durationMs: 100 }),
    span({ spanId: 'T5', name: 'stat', startedAt: t0 + 2100 }),
  ], alerts: [
    { timestamp: t0 + 1100, sessionId: 'session-a', level: 'warn', rule: 'budget-limit', message: '接近预算' },
    { timestamp: t0 + 1500, sessionId: 'session-a', level: 'block', rule: 'loop-guard', message: '重复失败' },
  ] };
}

export function hostileSnapshot(): ReporterSnapshot {
  const text = `中文 | \`code\`\n</script><img src=x onerror="alert(1)"> ${syntheticSecret}`;
  return { sessionId: syntheticSecret, spans: [span({
    sessionId: syntheticSecret, spanId: syntheticSecret, name: text, argsPreview: text, errorMessage: text,
  })], alerts: [{ timestamp: t0, sessionId: syntheticSecret, level: 'warn', rule: 'loop-guard', message: text }] };
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
