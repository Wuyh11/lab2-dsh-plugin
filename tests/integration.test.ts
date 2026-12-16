import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, createDefaultRuntime, resolveConfig } from '../src/index.js';
import { withProfilerTools } from '../src/tools/ProfilerTools.js';
import { MockCordisContext } from './helpers/MockCordisContext.js';

test('mock middleware cascades in order and deny short-circuits tool execution', async () => {
  const ctx = new MockCordisContext();
  const calls: string[] = [];
  ctx.on('tools/pre-execute', async (_event, next) => { calls.push('first'); return next(); });
  ctx.on('tools/pre-execute', () => { calls.push('deny'); return { kind: 'deny', reason: 'blocked' }; });
  ctx.on('tools/pre-execute', () => { calls.push('never'); return { kind: 'allow' }; });
  const outcome = await ctx.execute({ tool: 'shell', sessionId: 'a' }, async () => { calls.push('run'); return 'ok'; });
  assert.deepEqual(outcome, { kind: 'deny', reason: 'blocked' });
  assert.deepEqual(calls, ['first', 'deny']);
});

test('mock wraps tool execution in order and preserves exceptions', async () => {
  const ctx = new MockCordisContext();
  const calls: string[] = [];
  ctx.on('tools/execute', async (_event, next) => { calls.push('before-1'); const value = await next(); calls.push('after-1'); return value; });
  ctx.on('tools/execute', async (_event, next) => { calls.push('before-2'); const value = await next(); calls.push('after-2'); return value; });
  assert.equal(await ctx.execute({ tool: 'read' }, async () => { calls.push('run'); return 7; }), 7);
  assert.deepEqual(calls, ['before-1', 'before-2', 'run', 'after-2', 'after-1']);
  await assert.rejects(ctx.execute({ tool: 'read' }, async () => { throw new Error('tool failed'); }), /tool failed/);
});

test('context disposal reverses plugin registrations and stops interception', async () => {
  const ctx = new MockCordisContext();
  let intercepted = 0;
  let cleaned = 0;
  const handle = apply(ctx, undefined, {
    onPreExecute: () => { intercepted++; return { kind: 'deny', reason: 'guard' }; },
    onToolExecute: async (_event, next) => next(),
    onLlmResponse: () => undefined,
    tools: [{ name: 'profiler_reset', description: 'reset', execute: () => 'ok' }],
    onDispose: () => { cleaned++; },
  });
  assert.equal(ctx.listenerCount(), 3);
  assert.equal(ctx.registeredTools.size, 1);
  assert.deepEqual(await ctx.preExecute({ tool: 'shell' }), { kind: 'deny', reason: 'guard' });
  ctx.dispose();
  ctx.dispose();
  assert.equal(ctx.listenerCount(), 0);
  assert.equal(ctx.registeredTools.size, 0);
  assert.equal(cleaned, 1);
  assert.equal(handle.active, false);
  assert.deepEqual(await ctx.preExecute({ tool: 'shell' }), { kind: 'allow' });
  assert.equal(intercepted, 1);
});

test('parallel sessions isolate loop and budget state; approved reset restores only its session', async () => {
  const ctx = new MockCordisContext();
  const config = resolveConfig({ budget: { warnUsd: 0.1, maxUsd: 0.5 }, contextWindowTokens: 1_000_000 });
  const runtime = createDefaultRuntime(config);
  const modules = withProfilerTools(runtime, { async write() { /* no export in this scenario */ } },
    ({ sessionId }) => sessionId === 'a');
  const handle = apply(ctx, config, modules);
  const run = (sessionId: string, attempt: number) => ctx.execute(
    { sessionId, tool: 'search', args: { query: sessionId, attempt: sessionId === 'a' ? 1 : attempt } },
    async () => `result-${sessionId}`,
  );
  await Promise.all([run('a', 0), run('b', 0)]);
  await Promise.all([run('a', 1), run('b', 1)]);
  assert.equal((await run('a', 2) as { kind: string }).kind, 'deny');
  assert.equal(await run('b', 2), 'result-b');
  assert.equal(runtime.store.getSessionSnapshot('a').toolBlockedCount, 1);
  assert.equal(runtime.store.getSessionSnapshot('b').toolBlockedCount, 0);
  assert.equal(runtime.store.getSessionSnapshot('b').toolCallCount, 3);

  await ctx.llmResponse({ sessionId: 'a', model: 'deepseek-chat', durationMs: 1,
    usage: { inputTokens: 400_000, outputTokens: 0 } });
  assert.deepEqual(await ctx.preExecute({ sessionId: 'a', tool: 'other' }), { kind: 'allow' });
  assert.equal(await run('b', 3), 'result-b');
  assert.equal(runtime.store.getSessionSnapshot('a').alerts.filter(alert => alert.rule === 'budget-limit' && alert.level === 'warn').length, 1);
  assert.equal(runtime.store.getSessionSnapshot('b').alerts.filter(alert => alert.rule === 'budget-limit').length, 0);

  await ctx.invokeTool('profiler_reset', {}, 'a');
  assert.equal(runtime.store.getSessionSnapshot('a').spans.length, 0);
  assert.equal(runtime.store.getSessionSnapshot('b').toolCallCount, 4);
  assert.equal(await run('a', 4), 'result-a');
  handle.dispose();
  assert.equal(ctx.listenerCount(), 0);
  assert.equal(ctx.registeredTools.size, 0);
  assert.equal(await run('a', 5), 'result-a');
});

test('default runtime hard-blocks budget while allowing diagnostic pre-execution after denial', async () => {
  const ctx = new MockCordisContext();
  const handle = apply(ctx, { budget: { warnUsd: 0.1, maxUsd: 0.2 } });
  await ctx.llmResponse({ sessionId: 'costly', model: 'deepseek-chat', durationMs: 1,
    usage: { inputTokens: 1_000_000, outputTokens: 0 } });
  let ran = false;
  const result = await ctx.execute({ sessionId: 'costly', tool: 'shell' }, async () => { ran = true; return 'done'; });
  assert.equal((result as { kind: string }).kind, 'deny');
  assert.equal(ran, false);
  assert.ok(handle.getSessionSnapshot?.('costly').alerts.some(alert => alert.rule === 'budget-limit' && alert.level === 'block'));
  assert.deepEqual(await ctx.preExecute({ sessionId: 'costly', tool: 'profiler_summary' }), { kind: 'allow' });
  handle.dispose();
});
