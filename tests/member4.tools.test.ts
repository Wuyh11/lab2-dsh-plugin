import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProfilerTools } from '../src/tools/ProfilerTools.js';
import type { ReporterSnapshot } from '../src/reporters/MarkdownReporter.js';
import { deepFreeze, emptySnapshot, exportedAt, normalSnapshot, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const now = (): Date => new Date(exportedAt);

test('summary reads exactly the trusted current session and preserves the snapshot', async () => {
  const snapshot = deepFreeze(normalSnapshot());
  const before = JSON.stringify(snapshot);
  const reads: string[] = [];
  const tools = new ProfilerTools({ getSessionSnapshot(id) { reads.push(id); return snapshot; } }, testSanitizer, now);
  const result = await tools.summary({ sessionId: 'session-a' });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('Expected summary');
  assert.match(result.markdown, /1650/);
  assert.equal(result.exportedAt, exportedAt);
  assert.deepEqual(reads, ['session-a']);
  assert.equal(JSON.stringify(snapshot), before);
});

test('empty sessions succeed while missing context never falls back to another session', async () => {
  let reads = 0;
  const tools = new ProfilerTools({ getSessionSnapshot() { reads++; return emptySnapshot(); } }, testSanitizer, now);
  assert.equal((await tools.summary({ sessionId: '  ' })).ok, false);
  assert.equal(reads, 0);
  const result = await tools.summary({ sessionId: 'session-a' });
  assert.ok(result.ok);
  assert.match(result.markdown, /暂无记录/);
});

test('cross-session snapshots and backend errors return fixed safe diagnostics', async () => {
  const mismatch = new ProfilerTools({ getSessionSnapshot: () => emptySnapshot() }, testSanitizer, now);
  const result = await mismatch.summary({ sessionId: 'session-b' });
  assert.equal(result.ok, false);
  const broken = new ProfilerTools({ getSessionSnapshot() { throw new Error(syntheticSecret); } }, testSanitizer, now);
  assert.deepEqual(await broken.summary({ sessionId: 'session-a' }), result);
  assert.ok(!JSON.stringify(result).includes(syntheticSecret));
});

test('concurrent summaries keep independent session ids across asynchronous reads', async () => {
  const pending = new Map<string, (snapshot: ReporterSnapshot) => void>();
  const tools = new ProfilerTools({ getSessionSnapshot: id => new Promise(resolve => { pending.set(id, resolve); }) }, testSanitizer, now);
  const context = { sessionId: 'session-a' };
  const a = tools.summary(context);
  context.sessionId = 'session-b';
  const b = tools.summary(context);
  pending.get('session-b')?.({ ...emptySnapshot(), sessionId: 'session-b' });
  pending.get('session-a')?.(normalSnapshot());
  const [ra, rb] = await Promise.all([a, b]);
  assert.ok(ra.ok && rb.ok);
  assert.match(ra.markdown, /会话：session-a/);
  assert.match(rb.markdown, /会话：session-b/);
  assert.match(ra.markdown, /1650/);
  assert.match(rb.markdown, /暂无记录/);
});

test('redaction and invalid clock failures do not return partial reports', async () => {
  const reader = { getSessionSnapshot: () => normalSnapshot() };
  const brokenSanitizer = new ProfilerTools(reader, () => { throw new Error(syntheticSecret); }, now);
  const brokenClock = new ProfilerTools(reader, testSanitizer, () => new Date(NaN));
  for (const tools of [brokenSanitizer, brokenClock]) {
    const result = await tools.summary({ sessionId: 'session-a' });
    assert.equal(result.ok, false);
    assert.ok(!('markdown' in result));
    assert.ok(!JSON.stringify(result).includes(syntheticSecret));
  }
});
