import { createHash } from 'node:crypto';

export const REDACTED_PLACEHOLDER = '[REDACTED]';

const SENSITIVE_KEY_PATTERN =
  /(?:api[-_]?key|access[-_]?key|private[-_]?key|secret|token|password|passwd|pwd|authorization|cookie|credential)/i;

const SENSITIVE_VALUE_PATTERNS: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{10,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /(\b(?:api[-_]?key|token|secret|password|passwd|authorization)\s*[=:]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
];

function redactString(value: string): string {
  let sanitized = value;
  sanitized = sanitized.replace(SENSITIVE_VALUE_PATTERNS[0]!, REDACTED_PLACEHOLDER);
  sanitized = sanitized.replace(SENSITIVE_VALUE_PATTERNS[1]!, REDACTED_PLACEHOLDER);
  sanitized = sanitized.replace(SENSITIVE_VALUE_PATTERNS[2]!, `Bearer ${REDACTED_PLACEHOLDER}`);
  sanitized = sanitized.replace(
    SENSITIVE_VALUE_PATTERNS[3]!,
    (_match, prefix: string) => `${prefix}${REDACTED_PLACEHOLDER}`,
  );
  return sanitized;
}

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

export function redactSensitive(input: unknown, maxDepth = 12): unknown {
  const seen = new WeakSet<object>();

  function walk(value: unknown, depth: number): unknown {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'string') {
      return redactString(value);
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'bigint') {
      return value.toString();
    }
    if (typeof value === 'symbol' || typeof value === 'function') {
      return `[${typeof value}]`;
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (value instanceof RegExp) {
      return value.toString();
    }
    if (value instanceof Error) {
      return {
        name: value.name,
        message: redactString(value.message),
      };
    }
    if (typeof value !== 'object') {
      return String(value);
    }
    if (seen.has(value)) {
      return '[Circular]';
    }
    if (depth >= maxDepth) {
      return '[MaxDepth]';
    }

    seen.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map((item) => walk(item, depth + 1));
      }
      if (value instanceof Map) {
        const result: Record<string, unknown> = {};
        for (const [k, v] of value.entries()) {
          const keyStr = String(k);
          result[keyStr] = isSensitiveKey(keyStr) ? REDACTED_PLACEHOLDER : walk(v, depth + 1);
        }
        return result;
      }
      if (value instanceof Set) {
        return [...value].map((item) => walk(item, depth + 1));
      }

      const result: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value)) {
        result[key] = isSensitiveKey(key) ? REDACTED_PLACEHOLDER : walk(val, depth + 1);
      }
      return result;
    } finally {
      seen.delete(value);
    }
  }

  return walk(input, 0);
}

function canonicalize(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalize(item, seen));
    }
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key], seen);
    }
    return sorted;
  } finally {
    seen.delete(value);
  }
}

export function createArgsPreview(args: unknown, maxLength = 160): string {
  if (args === undefined) {
    return '';
  }
  const sanitized = redactSensitive(args);
  const raw = typeof sanitized === 'string' ? sanitized : JSON.stringify(canonicalize(sanitized));
  const text = raw ?? '';
  if (maxLength <= 0) {
    return '';
  }
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function hashArgs(args: unknown): string {
  const sanitized = redactSensitive(args);
  const canonical = JSON.stringify(canonicalize(sanitized)) ?? 'undefined';
  return createHash('sha256').update(canonical).digest('hex');
}

const CJK_CHAR_PATTERN = /[\u3400-\u9fff\uf900-\ufaff]/u;

export function estimateTextTokens(input: unknown): number {
  if (input === undefined || input === null) {
    return 0;
  }
  const sanitized = redactSensitive(input);
  const text =
    typeof sanitized === 'string' ? sanitized : (JSON.stringify(canonicalize(sanitized)) ?? '');
  if (text.length === 0) {
    return 0;
  }

  let cjkCount = 0;
  let otherCount = 0;
  for (const ch of text) {
    if (CJK_CHAR_PATTERN.test(ch)) {
      cjkCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return Math.max(1, Math.ceil(cjkCount / 1.5 + otherCount / 4));
}
