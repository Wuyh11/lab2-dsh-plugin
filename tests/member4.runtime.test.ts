import assert from 'node:assert/strict';
import test from 'node:test';
import { apply, createDefaultRuntime, resolveConfig } from '../src/index.js';
import { withProfilerTools } from '../src/tools/ProfilerTools.js';
import { MockCordisContext } from './helpers/MockCordisContext.js';

function setup() {
  const ctx = new MockCordisContext();
  const files = new Map<string, string>();
  const config = resolveConfig({ budget: { maxTokens: 10 } });
  const runtime = createDefaultRuntime(config);
  const modules = withProfilerTools(runtime, {
    async write(path, content) { files.set(path, content); },
  }, context => context.sessionId === 'a');
  const handle = apply(ctx, config, modules);
  const invoke = (tool: string, args = {}, sessionId = 'a') =>
    ctx.execute({ tool, args, sessionId }, () => ctx.invokeTool(tool, args, sessionId));
  return { ctx, files, handle, invoke, store: runtime.store };
}

test('apply registers diagnostics, reports real collector data and resets only the approved session', async () => {
  const { ctx, files, handle, invoke, store } = setup();
  assert.equal(ctx.registeredTools.size, 3);
  await ctx.execute({ sessionId: 'b', tool: 'other' }, async () => 1);
  await ctx.llmResponse({ sessionId: 'a', model: 'deepseek-chat', durationMs: 25,
    usage: { inputTokens: 8, outputTokens: 3 } });
  assert.equal((await ctx.preExecute({ sessionId: 'a', tool: 'read' })).kind, 'deny');
  assert.match(String(await invoke('profiler_summary')), /deepseek-chat|11/);
  for (const format of ['md', 'json', 'html']) {
    const path = `trace.${format}`;
    await invoke('profiler_export', { format, path });
    assert.ok(files.get(path)?.includes('11'));
  }
  const report = JSON.parse(files.get('trace.json')!);
  assert.equal(report.summary.totalTokens, 11);
  assert.equal(report.summary.blockedToolCount, 1);
  assert.equal(store.getSessionSnapshot('a').spans.length, 2);
  await assert.rejects(invoke('profiler_reset', {}, 'b'), /RESET_DENIED/);
  await invoke('profiler_reset');
  assert.equal(store.getSessionSnapshot('a').spans.length, 0);
  assert.equal(store.getSessionSnapshot('b').spans.length, 1);
  assert.equal((await ctx.preExecute({ sessionId: 'a', tool: 'read' })).kind, 'allow');
  const stale = ctx.registeredTools.get('profiler_summary')!;
  handle.dispose();
  assert.equal(ctx.listenerCount(), 0);
  assert.equal(ctx.registeredTools.size, 0);
  await assert.rejects(async () => stale.execute({}, { sessionId: 'a' }), /PROFILER_INACTIVE/);
});

test('reset cannot race an unfinished collector or leave its own trace', async () => {
  const { ctx, invoke, store, handle } = setup();
  await ctx.execute({ sessionId: 'a', tool: 'read' }, async () => {
    await assert.rejects(invoke('profiler_reset'), /RESET_FAILED/);
    return 'done';
  });
  assert.equal(store.getSessionSnapshot('a').toolCallCount, 1);
  await invoke('profiler_reset');
  assert.deepEqual(store.getSessionSnapshot('a').spans, []);
  handle.dispose();
});
