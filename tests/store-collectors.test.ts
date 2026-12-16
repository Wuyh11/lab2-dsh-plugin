import assert from 'node:assert/strict';
import test from 'node:test';
import { LlmCollector } from '../src/collectors/LlmCollector.js';
import { ToolCollector } from '../src/collectors/ToolCollector.js';
import { PricingCalculator } from '../src/engine/PricingCalculator.js';
import { TraceStore } from '../src/store/TraceStore.js';

test('LLM collector records cached usage and exact cost in its own session', () => {
  const store = new TraceStore();
  const pricing = new PricingCalculator();
  const collector = new LlmCollector(store, pricing.calculateCost, () => 1000);
  collector.onResponse({ sessionId: 'a', turnIndex: 2, model: 'deepseek-chat', startedAt: 900,
    durationMs: 100, usage: { inputTokens: 1000, outputTokens: 100, cacheHitTokens: 500 } });
  const a = store.getSessionSnapshot('a');
  assert.equal(a.totalInputTokens, 1000);
  assert.equal(a.totalCacheHitTokens, 500);
  assert.equal(a.totalTokens, 1100);
  assert.equal(a.totalCostUsd, (500 * 0.27 + 500 * 0.07 + 100 * 1.1) / 1_000_000);
  assert.equal(store.getSessionSnapshot('b').spans.length, 0);
});

test('tool collector redacts arguments and errors while preserving tool result and original error', async () => {
  const store = new TraceStore();
  let tick = 0;
  const collector = new ToolCollector(store, { wallNow: () => 100, elapsedNow: () => { tick += 5; return tick; } });
  const key = 'sk-' + 'syntheticMember5Key123';
  const event = { sessionId: 'a', tool: 'shell', args: { apiKey: key, query: 'safe' } };
  assert.equal(await collector.onExecute(event, async () => 'result'), 'result');
  const failure = new Error(`failed with ${key}`);
  await assert.rejects(collector.onExecute(event, async () => { throw failure; }), error => error === failure);
  const snapshot = store.getSessionSnapshot('a');
  assert.equal(snapshot.toolCallCount, 2);
  assert.equal(snapshot.toolErrorCount, 1);
  assert.equal(snapshot.spans[0]?.durationMs, 5);
  assert.equal(snapshot.spans[0]?.argsHash?.length, 64);
  assert.match(snapshot.spans[0]?.argsPreview ?? '', /REDACTED/);
  assert.doesNotMatch(JSON.stringify(snapshot), new RegExp(key));
});

test('parallel sessions retain independent counters, snapshots and reset', async () => {
  const store = new TraceStore(2);
  const collector = new ToolCollector(store);
  await Promise.all(['a', 'b', 'a', 'b'].map(async (sessionId, index) => {
    await collector.onExecute({ sessionId, tool: `tool-${sessionId}`, args: { index } }, async () => sessionId);
  }));
  const a = store.getSessionSnapshot('a');
  const b = store.getSessionSnapshot('b');
  assert.equal(a.toolCallCount, 2);
  assert.equal(b.toolCallCount, 2);
  assert.ok(a.spans.every(span => span.sessionId === 'a'));
  assert.ok(b.spans.every(span => span.sessionId === 'b'));
  assert.notStrictEqual(a.spans, store.getSessionSnapshot('a').spans);
  assert.equal(store.getSessionSnapshot('a').spans[0]?.name, 'tool-a');
  store.resetSession('a');
  assert.equal(store.getSessionSnapshot('a').toolCallCount, 0);
  assert.equal(store.getSessionSnapshot('b').toolCallCount, 2);
});
