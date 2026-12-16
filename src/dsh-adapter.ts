import type {
  CordisLikeContext,
  LlmResponseEvent,
  SpanStatus,
  TokenUsage,
  ToolExecutionEvent,
} from './types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/**
 * Normalizes both team ToolExecutionEvent (`tool`/`args`/`sessionId`) and real
 * `@deepseek-ai/dsh-tools` ToolExecution (`name`/`arguments`/`agent.session.id`).
 */
export function normalizeToolExecution(exec: unknown): ToolExecutionEvent {
  if (!isRecord(exec)) {
    return { tool: 'unknown-tool' };
  }

  const tool = readNonEmptyString(exec['tool']) ?? readNonEmptyString(exec['name']) ?? 'unknown-tool';

  let sessionId = readNonEmptyString(exec['sessionId']);
  if (!sessionId && isRecord(exec['agent']) && isRecord(exec['agent']['session'])) {
    sessionId = readNonEmptyString(exec['agent']['session']['id']);
  }

  const hasArgs = Object.hasOwn(exec, 'args') && exec['args'] !== undefined;
  const hasArguments = Object.hasOwn(exec, 'arguments') && exec['arguments'] !== undefined;
  const args = hasArgs ? exec['args'] : hasArguments ? exec['arguments'] : undefined;

  const rawTurn = exec['turnIndex'];
  const turnIndex =
    typeof rawTurn === 'number' && Number.isSafeInteger(rawTurn) && rawTurn >= 0
      ? rawTurn
      : undefined;

  const rawSignal = exec['signal'];
  const signal = rawSignal instanceof AbortSignal ? rawSignal : undefined;

  return {
    tool,
    ...(sessionId !== undefined ? { sessionId } : {}),
    ...(turnIndex !== undefined ? { turnIndex } : {}),
    ...(args !== undefined ? { args } : {}),
    ...(signal !== undefined ? { signal } : {}),
  };
}

/**
 * Extracts a failure message from a normalized `@deepseek-ai/dsh-tools`
 * ToolExecutionFailure (`{ isError: true, error?: { message }, content? }`).
 * Returns `undefined` for non-error results.
 */
export function extractToolResultError(result: unknown): string | undefined {
  if (!isRecord(result) || result['isError'] !== true) {
    return undefined;
  }
  if (isRecord(result['error'])) {
    const message = readNonEmptyString(result['error']['message']);
    if (message) {
      return message;
    }
    if (isRecord(result['error']['info'])) {
      const code = readNonEmptyString(result['error']['info']['code']);
      if (code) {
        return code;
      }
    }
  }
  if (Array.isArray(result['content'])) {
    for (const block of result['content']) {
      if (isRecord(block) && block['type'] === 'text') {
        const text = readNonEmptyString(block['text']);
        if (text) {
          return text;
        }
      }
    }
  }
  return 'Tool execution returned an error result';
}

function readNonNegativeInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/**
 * Converts real `@deepseek-ai/dsh-llm` disjoint TokenUsage (where `inputTokens`
 * excludes `cacheReadTokens` and `cacheWriteTokens`) into canonical TokenUsage
 * (where `inputTokens` includes `cacheHitTokens`).
 */
export function convertDshLlmUsage(rawUsage: unknown): TokenUsage | undefined {
  if (!isRecord(rawUsage)) {
    return undefined;
  }
  const uncachedInput = readNonNegativeInt(rawUsage['inputTokens']);
  const outputTokens = readNonNegativeInt(rawUsage['outputTokens']);
  if (uncachedInput === undefined || outputTokens === undefined) {
    return undefined;
  }

  const cacheReadTokens = readNonNegativeInt(rawUsage['cacheReadTokens']) ?? 0;
  const cacheWriteTokens = readNonNegativeInt(rawUsage['cacheWriteTokens']) ?? 0;
  const legacyCacheHit = readNonNegativeInt(rawUsage['cacheHitTokens']);

  if (legacyCacheHit !== undefined && rawUsage['cacheReadTokens'] === undefined) {
    if (legacyCacheHit > uncachedInput) {
      return undefined;
    }
    return {
      inputTokens: uncachedInput,
      outputTokens,
      cacheHitTokens: legacyCacheHit,
    };
  }

  const totalInputTokens = uncachedInput + cacheReadTokens + cacheWriteTokens;
  if (!Number.isSafeInteger(totalInputTokens)) {
    return undefined;
  }
  return {
    inputTokens: totalInputTokens,
    outputTokens,
    ...(cacheReadTokens > 0 ? { cacheHitTokens: cacheReadTokens } : {}),
  };
}

/**
 * Wraps the real `@deepseek-ai/dsh-llm` `'llm/stream'` waterfall transparently:
 * yields every chunk untouched while recording model, latency, usage, and finish status.
 */
export function wrapLlmStream(
  options: unknown,
  next: () => AsyncIterable<unknown>,
  onResponse: (event: LlmResponseEvent) => void | Promise<void>,
  now: () => number = Date.now,
  turnCounter?: Map<string, number>,
): AsyncIterable<unknown> {
  const startedAt = now();
  const model = (isRecord(options) ? readNonEmptyString(options['model']) : undefined) ?? 'unknown-model';
  const sessionId = isRecord(options) ? readNonEmptyString(options['sessionId']) : undefined;

  const stream = next();

  return {
    async *[Symbol.asyncIterator](): AsyncIterator<unknown> {
      let latestUsage: TokenUsage | undefined;
      let status: SpanStatus = 'ok';
      let errorMessage: string | undefined;

      try {
        for await (const chunk of stream) {
          if (isRecord(chunk)) {
            if (chunk['type'] === 'usage') {
              const converted = convertDshLlmUsage(chunk['usage']);
              if (converted) {
                latestUsage = converted;
              }
            } else if (chunk['type'] === 'finish' && isRecord(chunk['reason'])) {
              const kind = chunk['reason']['kind'];
              if (kind === 'error' || kind === 'aborted') {
                status = 'error';
                if (isRecord(chunk['reason']['failure'])) {
                  errorMessage =
                    readNonEmptyString(chunk['reason']['failure']['message']) ?? String(kind);
                } else {
                  errorMessage = String(kind);
                }
              }
            }
          }
          yield chunk;
        }
      } catch (error) {
        status = 'error';
        errorMessage = error instanceof Error ? error.message : String(error);
        throw error;
      } finally {
        try {
          const durationMs = Math.max(0, now() - startedAt);
          const sessionKey = sessionId ?? 'unknown';
          const turnIndex = turnCounter ? (turnCounter.get(sessionKey) ?? 0) : 0;
          if (turnCounter) {
            turnCounter.set(sessionKey, turnIndex + 1);
          }
          await onResponse({
            ...(sessionId !== undefined ? { sessionId } : {}),
            turnIndex,
            model,
            startedAt,
            durationMs,
            status,
            ...(latestUsage !== undefined ? { usage: latestUsage } : {}),
            ...(errorMessage !== undefined ? { errorMessage } : {}),
          });
        } catch {
          // Never allow profiler bookkeeping to interrupt or alter the model stream.
        }
      }
    },
  };
}

/**
 * Detects a real `@deepseek-ai/cordis` / `@deepseek-ai/dsh` host context without
 * importing Cordis runtime dependencies.
 */
export function isNativeDshHost(ctx: CordisLikeContext): boolean {
  if (typeof Reflect.get(ctx, 'waterfall') === 'function') {
    return true;
  }
  const tools: unknown = Reflect.get(ctx, 'tools');
  if (isRecord(tools) && typeof tools['getAll'] === 'function') {
    return true;
  }
  return false;
}
