import assert from 'node:assert/strict';
import test from 'node:test';
import { apply } from '../src/index.js';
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
