import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HtmlFlamegraphReporter } from '../src/reporters/HtmlFlamegraphReporter.js';
import { MarkdownReporter } from '../src/reporters/MarkdownReporter.js';
import { deepFreeze, emptySnapshot, exportedAt, hostileSnapshot, incompleteSnapshot, normalSnapshot, span, syntheticSecret, testSanitizer } from './member4.fixtures.js';

const renderer = new HtmlFlamegraphReporter(testSanitizer);
const options = { exportedAt };

test('HTML embeds the shared report without mutating input and is deterministic', () => {
  const snapshot = deepFreeze(normalSnapshot());
  const before = JSON.stringify(snapshot);
  const html = renderer.render(snapshot, options);
  const embedded = html.match(/<script type="application\/json" id="report-data">(.*?)<\/script>/s)?.[1];
  assert.ok(embedded);
  assert.deepEqual(JSON.parse(embedded), new MarkdownReporter(testSanitizer).prepare(snapshot, options));
  assert.match(html, /\$0\.003000/);
  assert.match(html, /id="tokens">1650/);
  assert.match(html, /id="success">75\.0%/);
  assert.equal(html, renderer.render(snapshot, options));
  assert.equal(JSON.stringify(snapshot), before);
});

test('hostile text cannot close the data script and secrets are removed', () => {
  const html = renderer.render(deepFreeze(hostileSnapshot()), options);
  assert.equal((html.match(/<script\b/g) ?? []).length, 2);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2);
  assert.ok(!html.includes(syntheticSecret));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('\\u003c/script\\u003e'));
  assert.ok(html.includes('&lt;img'));
  assert.doesNotMatch(html, /<(?:script|link|img)[^>]+(?:src|href)=/);
});

test('empty, all unknown, zero duration and tiny costs remain explicit', () => {
  assert.match(renderer.render(emptySnapshot(), options), /id="success">N\/A/);
  assert.match(renderer.render(incompleteSnapshot(), options), /id="cost">未知/);
  const html = renderer.render({sessionId:'session-a',spans:[span({costUsd:1e-8})],alerts:[]},options);
  assert.match(html,/&lt; \$0\.000001/);
  assert.match(html,/观测跨度 <strong>0 ms/);
});

test('HTML rejects invalid input and sanitizer failures without partial output', () => {
  assert.throws(() => renderer.render({sessionId:'session-a',spans:[span({durationMs:NaN})],alerts:[]},options),/numeric/);
  const broken = new HtmlFlamegraphReporter(() => {throw new Error(syntheticSecret);});
  assert.throws(() => broken.render(hostileSnapshot(),options),{message:'Report redaction failed'});
});
