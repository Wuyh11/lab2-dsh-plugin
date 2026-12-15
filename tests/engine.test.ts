import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveConfig } from '../src/config.js';
import { BudgetGuard } from '../src/engine/BudgetGuard.js';
import { ContextMonitor } from '../src/engine/ContextMonitor.js';
import { PreExecuteMiddleware } from '../src/engine/PreExecuteMiddleware.js';
import { PricingCalculator } from '../src/engine/PricingCalculator.js';
import { hashArgs } from '../src/redact.js';
import { TraceStore } from '../src/store/TraceStore.js';

test('DeepSeek pricing counts cache hits once and preserves sub-cent precision', () => {
  const calculator = new PricingCalculator();
  const usage = { inputTokens: 1_000_000, outputTokens: 250_000, cacheHitTokens: 400_000 };
  assert.equal(calculator.calculate('deepseek-chat', usage).costUsd, 0.6 * 0.27 + 0.4 * 0.07 + 0.25 * 1.1);
  assert.equal(calculator.calculate('deepseek-reasoner', usage).costUsd, 0.6 * 0.55 + 0.4 * 0.14 + 0.25 * 2.19);
  assert.equal(calculator.calculate('deepseek-chat', { inputTokens: 1, outputTokens: 0, cacheHitTokens: 1 }).costUsd, 0.07 / 1_000_000);
  assert.deepEqual(calculator.calculate('unknown', usage), { costUsd: 0, knownPrice: false });
  assert.throws(() => calculator.calculate('deepseek-chat', { inputTokens: 1, outputTokens: 0, cacheHitTokens: 2 }), RangeError);
});

test('budget warns once per session and blocks at cost or token limit', () => {
  const guard = new BudgetGuard({ warnUsd: 0.5, maxUsd: 2, maxTokens: 100 });
  const totals = (sessionId: string, totalCostUsd: number, totalTokens = 0) => ({ sessionId, totalCostUsd, totalTokens });
  assert.equal(guard.evaluate(totals('a', 0.49), 1), undefined);
  assert.equal(guard.evaluate(totals('a', 0.5), 2)?.level, 'warn');
  assert.equal(guard.evaluate(totals('a', 1.5), 3), undefined);
  assert.equal(guard.evaluate(totals('b', 0.5), 4)?.level, 'warn');
  assert.equal(guard.evaluate(totals('a', 2), 5)?.level, 'block');
  assert.equal(guard.evaluate(totals('a', 0, 100), 6)?.level, 'block');
  guard.resetSession('a');
  assert.equal(guard.evaluate(totals('a', 0.5), 7)?.level, 'warn');
});

test('context warning starts at 80 percent and does not repeat for unchanged input', () => {
  const monitor = new ContextMonitor({ contextWindowTokens: 1000, contextWarningRatio: 0.8 });
  const usage = (sessionId: string, latestContextTokens: number, totalInputTokens: number) => ({ sessionId, latestContextTokens, totalInputTokens });
  assert.equal(monitor.evaluate(usage('a', 799, 799), 1), undefined);
  assert.equal(monitor.evaluate(usage('a', 800, 800), 2)?.rule, 'context-bloat');
  assert.equal(monitor.evaluate(usage('a', 800, 800), 3), undefined);
  assert.equal(monitor.evaluate(usage('b', 800, 800), 4)?.rule, 'context-bloat');
  assert.equal(monitor.evaluate(usage('a', 900, 1700), 5)?.rule, 'context-bloat');
});

test('pre-execute blocks third identical-argument attempt and never calls downstream', async () => {
  const store = new TraceStore();
  const guard = new PreExecuteMiddleware(store, resolveConfig(), () => 10);
  let downstream = 0;
  const next = async () => { downstream++; return { kind: 'allow' } as const; };
  const event = { sessionId: 'a', tool: 'shell', args: { command: 'retry' } };
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await guard.onPreExecute(event, next), { kind: 'allow' });
    store.recordSpan({ spanId: String(i), sessionId: 'a', turnIndex: i, kind: 'tool', name: 'shell',
      startedAt: i, durationMs: 1, status: 'ok', argsHash: hashArgs(event.args) });
  }
  assert.equal((await guard.onPreExecute(event, next)).kind, 'deny');
  assert.equal(downstream, 2);
  assert.equal(store.getSessionSnapshot('a').alerts.at(-1)?.rule, 'loop-guard');
  assert.equal(store.getSessionSnapshot('a').toolBlockedCount, 1);
});

test('three consecutive matching errors block the next attempt even with different arguments', async () => {
  const store = new TraceStore();
  const guard = new PreExecuteMiddleware(store, resolveConfig(), () => 20);
  const next = async () => ({ kind: 'allow' } as const);
  for (let i = 0; i < 3; i++) {
    assert.equal((await guard.onPreExecute({ sessionId: 'a', tool: 'shell', args: { attempt: i } }, next)).kind, 'allow');
    store.recordSpan({ spanId: String(i), sessionId: 'a', turnIndex: i, kind: 'tool', name: 'shell',
      startedAt: i, durationMs: 1, status: 'error', argsHash: hashArgs({ attempt: i }), errorMessage: 'same failure' });
  }
  const decision = await guard.onPreExecute({ sessionId: 'a', tool: 'shell', args: { attempt: 3 } }, next);
  assert.equal(decision.kind, 'deny');
  if (decision.kind === 'deny') assert.match(decision.reason, /same error/);
});
