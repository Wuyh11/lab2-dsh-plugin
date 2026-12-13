import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JsonReporter } from '../src/reporters/JsonReporter.js';
import { MarkdownReporter } from '../src/reporters/MarkdownReporter.js';
import { deepFreeze, emptySnapshot, exportedAt, hostileSnapshot, normalSnapshot, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const reporter = new JsonReporter(testSanitizer);
const options = { exportedAt };

test('JSON round-trips to the exact common prepared representation', () => {
  const snapshot = deepFreeze(normalSnapshot());
  const before = JSON.stringify(snapshot);
  const json = reporter.render(snapshot, options);
  const parsed: unknown = JSON.parse(json);
  assert.deepEqual(parsed, new MarkdownReporter(testSanitizer).prepare(snapshot, options));
  assert.match(json, /"schemaVersion": "1.0.0"/);
  assert.match(json, /"exportedAt": "2026-12-10T10:00:00.000Z"/);
  assert.equal(json, reporter.render(snapshot, options));
  assert.equal(JSON.stringify(snapshot), before);
});

test('every exported free-text field is sanitized and extra fields are excluded', () => {
  const hostile = hostileSnapshot();
  const snapshot = { ...hostile, rawRequest: syntheticSecret,
    spans: hostile.spans.map(s => ({ ...s, rawArgs: { authorization: syntheticSecret }, argsHash: syntheticSecret })) };
  const json = reporter.render(deepFreeze(snapshot), options);
  assert.ok(!json.includes(syntheticSecret));
  assert.ok(!json.includes('rawArgs'));
  assert.ok(!json.includes('rawRequest'));
  assert.ok(!json.includes('argsHash'));
  assert.ok(json.includes('[REDACTED]'));
  assert.doesNotThrow(() => JSON.parse(json));
});

test('empty JSON is valid and redaction exceptions do not produce an export', () => {
  assert.doesNotThrow(() => JSON.parse(reporter.render(emptySnapshot(), options)));
  const broken = new JsonReporter(() => { throw new Error(syntheticSecret); });
  assert.throws(() => broken.render(hostileSnapshot(), options), { message: 'Report redaction failed' });
});
