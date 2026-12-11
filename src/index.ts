import { resolveConfig } from './config.js';
import type {
  CordisLikeContext,
  Disposable,
  LlmResponseEvent,
  PartialProfilerConfig,
  PreToolDecision,
  ProfilerHandle,
  ProfilerRuntimeModules,
  ToolExecutionEvent,
} from './types.js';

export const name = 'dsh-profiler';
export const inject = {
  optional: ['tools', 'logger'],
} as const;

function logWarning(ctx: CordisLikeContext, message: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  ctx.logger?.warn(`[${name}] ${message}: ${detail}`);
}

export function apply(
  ctx: CordisLikeContext,
  rawConfig?: PartialProfilerConfig,
  modules?: ProfilerRuntimeModules,
): ProfilerHandle {
  const config = resolveConfig(rawConfig);

  if (!config.enabled) {
    return {
      config,
      active: false,
      dispose: () => undefined,
    };
  }

  let active = true;

  const disposeEffect = ctx.effect(() => {
    const disposables: Disposable[] = [];

    if (modules?.onPreExecute) {
      const handler = modules.onPreExecute;
      disposables.push(
        ctx.on(
          'tools/pre-execute',
          async (
            exec: ToolExecutionEvent,
            next: () => Promise<PreToolDecision>,
          ): Promise<PreToolDecision> => {
            try {
              return await handler(exec, next);
            } catch (error) {
              logWarning(ctx, 'tools/pre-execute guard failed; failing open to protect session', error);
              return next();
            }
          },
        ),
      );
    }

    if (modules?.onToolExecute) {
      const handler = modules.onToolExecute;
      disposables.push(
        ctx.on(
          'tools/execute',
          async (
            exec: ToolExecutionEvent,
            next: () => Promise<unknown>,
          ): Promise<unknown> => {
            let nextInvoked = false;
            let nextSucceeded = false;
            let nextFailed = false;
            let toolResult: unknown;
            const trackedNext = async (): Promise<unknown> => {
              nextInvoked = true;
              try {
                toolResult = await next();
                nextSucceeded = true;
                return toolResult;
              } catch (toolError) {
                nextFailed = true;
                throw toolError;
              }
            };
            try {
              return await handler(exec, trackedNext);
            } catch (error) {
              if (nextFailed) {
                throw error;
              }
              if (nextSucceeded) {
                logWarning(
                  ctx,
                  'tools/execute collector failed after tool succeeded; returning tool result',
                  error,
                );
                return toolResult;
              }
              if (!nextInvoked) {
                logWarning(ctx, 'tools/execute collector failed before dispatch; falling back', error);
                return next();
              }
              throw error;
            }
          },
        ),
      );
    }

    if (modules?.onLlmResponse) {
      const handler = modules.onLlmResponse;
      disposables.push(
        ctx.on('llm/response', async (event: LlmResponseEvent): Promise<void> => {
          try {
            await handler(event);
          } catch (error) {
            logWarning(ctx, 'llm/response collector failed', error);
          }
        }),
      );
    }

    if (modules?.tools && ctx.tools) {
      for (const tool of modules.tools) {
        try {
          disposables.push(ctx.tools.register(tool));
        } catch (error) {
          logWarning(ctx, `failed to register tool '${tool.name}'`, error);
        }
      }
    }

    return () => {
      active = false;
      for (let i = disposables.length - 1; i >= 0; i -= 1) {
        try {
          disposables[i]!();
        } catch (error) {
          logWarning(ctx, 'failed to dispose resource', error);
        }
      }
      disposables.length = 0;
      if (modules?.onDispose) {
        try {
          modules.onDispose();
        } catch (error) {
          logWarning(ctx, 'onDispose hook failed', error);
        }
      }
    };
  });

  return {
    config,
    get active(): boolean {
      return active;
    },
    dispose: () => {
      active = false;
      disposeEffect();
    },
  };
}

export { DEFAULT_MODEL_PRICING, DEFAULT_PROFILER_CONFIG, resolveConfig } from './config.js';
export {
  REDACTED_PLACEHOLDER,
  createArgsPreview,
  estimateTextTokens,
  hashArgs,
  isSensitiveKey,
  redactSensitive,
} from './redact.js';
export type {
  AlertEvent,
  AlertLevel,
  AlertRule,
  BudgetConfig,
  CordisLikeContext,
  CordisLogger,
  CordisToolsService,
  Disposable,
  LlmResponseEvent,
  LoopGuardConfig,
  ModelPricing,
  PartialProfilerConfig,
  PreToolDecision,
  ProfilerConfig,
  ProfilerHandle,
  ProfilerRuntimeModules,
  ProfilerToolContext,
  ProfilerToolDefinition,
  SessionSnapshot,
  SpanKind,
  SpanStatus,
  TokenUsage,
  ToolExecutionEvent,
  ToolStatSummary,
  TraceSpan,
} from './types.js';
