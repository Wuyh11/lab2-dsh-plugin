import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { extractToolResultError } from '../dsh-adapter.js';
import { createArgsPreview, hashArgs, redactSensitive } from '../redact.js';
import { TraceStore } from '../store/TraceStore.js';
import type { ToolExecutionEvent, TraceSpan } from '../types.js';

export interface ToolCollectorClock {
  readonly wallNow: () => number;
  readonly elapsedNow: () => number;
}

const SYSTEM_CLOCK: ToolCollectorClock = {
  wallNow: () => Date.now(),
  elapsedNow: () => performance.now(),
};

function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return String(redactSensitive(text));
}

/** Middleware for tools/execute. The wrapped tool is called once and its result/error is preserved. */
export class ToolCollector {
  constructor(
    private readonly store: TraceStore,
    private readonly clock: ToolCollectorClock = SYSTEM_CLOCK,
  ) {}

  async onExecute(exec: ToolExecutionEvent, next: () => Promise<unknown>): Promise<unknown> {
    const startedAt = this.clock.wallNow();
    const startTick = this.clock.elapsedNow();
    let argsHash: string | undefined;
    let argsPreview: string | undefined;
    try {
      // Both helpers redact before deriving a value. Never retain the raw args object.
      argsHash = hashArgs(exec.args);
      argsPreview = createArgsPreview(exec.args);
    } catch {
      // Unserializable or hostile arguments must never prevent execution.
    }

    const record = (status: 'ok' | 'error', error?: unknown): void => {
      try {
        const span: TraceSpan = {
          spanId: randomUUID(),
          sessionId: exec.sessionId?.trim() || 'unknown',
          turnIndex: Number.isSafeInteger(exec.turnIndex) && (exec.turnIndex ?? -1) >= 0
            ? exec.turnIndex! : 0,
          kind: 'tool',
          name: exec.tool || 'unknown-tool',
          startedAt,
          durationMs: Math.max(0, this.clock.elapsedNow() - startTick),
          status,
          ...(argsHash === undefined ? {} : { argsHash }),
          ...(argsPreview === undefined ? {} : { argsPreview }),
          ...(status === 'error' ? { errorMessage: errorText(error) } : {}),
        };
        this.store.recordSpan(span);
      } catch {
        // Observability must never alter a tool result or mask the original error.
      }
    };

    try {
      const result = await next();
      const normalizedError = extractToolResultError(result);
      if (normalizedError !== undefined) {
        record('error', normalizedError);
      } else {
        record('ok');
      }
      return result;
    } catch (error) {
      record('error', error);
      throw error;
    }
  }
}
