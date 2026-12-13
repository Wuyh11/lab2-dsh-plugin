import assert from 'node:assert/strict';
import test from 'node:test';
import { createArgsPreview, hashArgs, redactSensitive, REDACTED_PLACEHOLDER } from '../src/redact.js';

test('redacts nested sensitive fields, arrays and inline sk keys without changing input', () => {
  const input = { safe: 'visible', nested: [{ apiKey: 'sk-abcdefgh1234', password: 'hidden' }],
    message: 'key sk-abcdefgh1234 was used' };
  const result = redactSensitive(input) as typeof input;
  assert.equal(result.safe, 'visible');
  assert.equal(result.nested[0]?.apiKey, REDACTED_PLACEHOLDER);
  assert.equal(result.nested[0]?.password, REDACTED_PLACEHOLDER);
  assert.doesNotMatch(result.message, /sk-abcdefgh1234/);
  assert.equal(input.nested[0]?.password, 'hidden');
});

test('previews and hashes never expose secrets, and hashes ignore object key order', () => {
  const left = { query: 'lookup', token: 'first-secret', nested: { a: 1, b: 2 } };
  const right = { nested: { b: 2, a: 1 }, token: 'second-secret', query: 'lookup' };
  assert.equal(hashArgs(left), hashArgs(right));
  const preview = createArgsPreview(left);
  assert.match(preview, /\[REDACTED\]/);
  assert.doesNotMatch(preview, /first-secret/);
});
