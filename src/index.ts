import { LlmCollector } from './collectors/LlmCollector.js';
import { ToolCollector } from './collectors/ToolCollector.js';
import { resolveConfig } from './config.js';
import {
  isNativeDshHost,
  normalizeToolExecution,
  wrapLlmStream,
} from './dsh-adapter.js';
import { PreExecuteMiddleware } from './engine/PreExecuteMiddleware.js';
import { PricingCalculator } from './engine/PricingCalculator.js';
import { sanitizeReportText } from './reporters/MarkdownReporter.js';
import { TraceStore } from './store/TraceStore.js';
import {
  LocalReportFileWriter,
  ProfilerTools,
  type DshProfilerHost,
  type DshProfilerToolDefinition,
} from './tools/ProfilerTools.js';
import type {
  CordisLikeContext,
  Disposable,
  LlmResponseEvent,
  PartialProfilerConfig,
  PreToolDecision,
  ProfilerConfig,
  ProfilerHandle,
  ProfilerRuntimeModules,
  ToolExecutionEvent,
} from './types.js';

export const name = 'dsh-profiler';

const DIAGNOSTIC_TOOL_NAMES = new Set([
  'profiler_summary',
  'profiler_export',
  'profiler_reset',
]);

export interface DefaultProfilerRuntime extends ProfilerRuntimeModules {
  readonly store: TraceStore;
  readonly pricing: PricingCalculator;
  readonly toolCollector: ToolCollector;
  readonly llmCollector: LlmCollector;
  readonly preExecute: PreExecuteMiddleware;
}

export function createDefaultRuntime(config: ProfilerConfig): DefaultProfilerRuntime {
  const store = new TraceStore(config.maxSpansPerSession);
  const pricing = new PricingCalculator(config.pricing);
  const toolCollector = new ToolCollector(store);
  const llmCollector = new LlmCollector(store, pricing.calculateCost);
  const preExecute = new PreExecuteMiddleware(store, config);
  const streamTurnCounts = new Map<string, number>();

  const resetSession = (sessionId: string): void => {
    const id = sessionId.trim() || 'unknown';
    streamTurnCounts.delete(id);
    preExecute.resetSession(id);
  };

  const withInferredTurn = (exec: ToolExecutionEvent): ToolExecutionEvent => {
    if (exec.turnIndex !== undefined) {
      return exec;
    }
    const id = exec.sessionId?.trim() || 'unknown';
    const llmTurns = streamTurnCounts.get(id);
    if (llmTurns !== undefined && llmTurns > 0) {
      return { ...exec, turnIndex: llmTurns - 1 };
    }
    return exec;
  };

  return {
    store,
    pricing,
    toolCollector,
    llmCollector,
    preExecute,
    onPreExecute: (exec, next) => preExecute.onPreExecute(withInferredTurn(exec), next),
    onToolExecute: (exec, next) =>
      DIAGNOSTIC_TOOL_NAMES.has(exec.tool) ? next() : toolCollector.onExecute(withInferredTurn(exec), next),
    onLlmResponse: (event) => llmCollector.onResponse(event),
    onLlmStream: (options, next) =>
      wrapLlmStream(options, next, (event) => llmCollector.onResponse(event), Date.now, streamTurnCounts),
    getSessionSnapshot: (sessionId) => store.getSessionSnapshot(sessionId),
    resetSession,
    onDispose: () => {
      streamTurnCounts.clear();
      preExecute.onDispose();
    },
  };
}

function logWarning(ctx: CordisLikeContext, message: string, error: unknown): void {
  const detail = error instanceof Error ? error.message : String(error);
  ctx.logger?.warn(`[${name}] ${message}: ${detail}`);
}

function attachNativeToolsOnContext(
  targetCtx: CordisLikeContext,
  config: ProfilerConfig,
  runtime: DefaultProfilerRuntime,
): Disposable | undefined {
  const rawTools: unknown = Reflect.get(targetCtx, 'tools');
  if (typeof rawTools !== 'object' || rawTools === null) {
    return undefined;
  }
  const registerFn: unknown = Reflect.get(rawTools, 'register');
  if (typeof registerFn !== 'function') {
    return undefined;
  }

  const writer = config.reportDir ? new LocalReportFileWriter(config.reportDir) : undefined;
  const profilerTools = new ProfilerTools(
    { getSessionSnapshot: (sessionId) => runtime.store.getSessionSnapshot(sessionId) },
    sanitizeReportText,
    () => new Date(),
    writer,
  );

  const nativeHost: DshProfilerHost = {
    tools: {
      register: (tool: DshProfilerToolDefinition) =>
        (registerFn as (t: DshProfilerToolDefinition) => Disposable).call(rawTools, tool),
    },
    effect: (callback) => targetCtx.effect(callback),
  };

  let pendingCleanup: (() => Promise<unknown>) | undefined;
  let disposedEarly = false;

  void profilerTools
    .register(nativeHost)
    .then((result) => {
      if (!result.ok) {
        logWarning(targetCtx, `native tool registration failed (${result.code})`, new Error(result.code));
        return;
      }
      if (disposedEarly) {
        void result.dispose();
        return;
      }
      pendingCleanup = result.dispose;
    })
    .catch((error: unknown) => {
      logWarning(targetCtx, 'native tool registration rejected', error);
    });

  return () => {
    disposedEarly = true;
    if (pendingCleanup) {
      const cleanup = pendingCleanup;
      pendingCleanup = undefined;
      void cleanup();
    }
  };
}

function registerNativeDshTools(
  ctx: CordisLikeContext,
  config: ProfilerConfig,
  runtime: DefaultProfilerRuntime,
): Disposable | undefined {
  const injectFn: unknown = Reflect.get(ctx, 'inject');
  if (typeof injectFn === 'function') {
    const fork = (
      injectFn as (deps: readonly string[], callback: (subCtx: CordisLikeContext) => void) => { dispose?: Disposable } | void
    ).call(ctx, ['tools'], (toolsCtx: CordisLikeContext) => {
      const cleanup = attachNativeToolsOnContext(toolsCtx, config, runtime);
      if (cleanup) {
        toolsCtx.effect(() => cleanup);
      }
    });
    if (fork && typeof fork.dispose === 'function') {
      const disposeFork = fork.dispose.bind(fork);
      return () => {
        disposeFork();
      };
    }
    return undefined;
  }
  return attachNativeToolsOnContext(ctx, config, runtime);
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

  const nativeHost = isNativeDshHost(ctx);
  const defaultRuntime = modules === undefined ? createDefaultRuntime(config) : undefined;
  const runtime: ProfilerRuntimeModules = modules ?? defaultRuntime!;
  let active = true;

  const disposeEffect = ctx.effect(() => {
    const disposables: Disposable[] = [];

    if (runtime.onPreExecute) {
      const handler = runtime.onPreExecute;
      disposables.push(
        ctx.on(
          'tools/pre-execute',
          async (
            rawExec: ToolExecutionEvent,
            next: () => Promise<PreToolDecision>,
          ): Promise<PreToolDecision> => {
            try {
              const exec = normalizeToolExecution(rawExec);
              return await handler(exec, next);
            } catch (error) {
              logWarning(ctx, 'tools/pre-execute guard failed; failing open to protect session', error);
              return next();
            }
          },
        ),
      );
    }

    if (runtime.onToolExecute) {
      const handler = runtime.onToolExecute;
      disposables.push(
        ctx.on(
          'tools/execute',
          async (
            rawExec: ToolExecutionEvent,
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
              const exec = normalizeToolExecution(rawExec);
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

    if (runtime.onLlmResponse) {
      const handler = runtime.onLlmResponse;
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

    const llmStreamHandler =
      modules?.onLlmStream ?? (nativeHost ? runtime.onLlmStream : undefined);
    if (llmStreamHandler) {
      disposables.push(
        ctx.on('llm/stream', (options: unknown, next: unknown) => {
          if (typeof next !== 'function') {
            return undefined;
          }
          const invokeNext = next as () => AsyncIterable<unknown>;
          try {
            return llmStreamHandler(options, invokeNext);
          } catch (error) {
            logWarning(ctx, 'llm/stream collector failed; falling back to raw stream', error);
            return invokeNext();
          }
        }),
      );
    }

    if (runtime.tools && ctx.tools) {
      for (const tool of runtime.tools) {
        try {
          disposables.push(ctx.tools.register(tool));
        } catch (error) {
          logWarning(ctx, `failed to register tool '${tool.name}'`, error);
        }
      }
    } else if (nativeHost && defaultRuntime) {
      const disposeNativeTools = registerNativeDshTools(ctx, config, defaultRuntime);
      if (disposeNativeTools) {
        disposables.push(disposeNativeTools);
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
      if (runtime.onDispose) {
        try {
          runtime.onDispose();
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
    ...(runtime.getSessionSnapshot ? { getSessionSnapshot: runtime.getSessionSnapshot } : {}),
    ...(runtime.resetSession ? { resetSession: runtime.resetSession } : {}),
    dispose: () => {
      active = false;
      disposeEffect();
    },
  };
}

export { LlmCollector, type LlmCostCalculator } from './collectors/LlmCollector.js';
export { ToolCollector, type ToolCollectorClock } from './collectors/ToolCollector.js';
export { DEFAULT_MODEL_PRICING, DEFAULT_PROFILER_CONFIG, resolveConfig } from './config.js';
export {
  convertDshLlmUsage,
  extractToolResultError,
  isNativeDshHost,
  normalizeToolExecution,
  wrapLlmStream,
} from './dsh-adapter.js';
export { BudgetGuard } from './engine/BudgetGuard.js';
export { ContextMonitor } from './engine/ContextMonitor.js';
export { LoopDetector } from './engine/LoopDetector.js';
export { PreExecuteMiddleware, type GuardStore } from './engine/PreExecuteMiddleware.js';
export { PricingCalculator, type PriceQuote } from './engine/PricingCalculator.js';
export {
  REDACTED_PLACEHOLDER,
  createArgsPreview,
  estimateTextTokens,
  hashArgs,
  isSensitiveKey,
  redactSensitive,
} from './redact.js';
export { HtmlFlamegraphReporter } from './reporters/HtmlFlamegraphReporter.js';
export { JsonReporter } from './reporters/JsonReporter.js';
export {
  MarkdownReporter,
  sanitizeReportText,
  type PreparedReport,
  type ReportAlert,
  type ReportSpan,
  type ReportSummary,
  type ReportTextSanitizer,
  type ReportToolSummary,
  type ReporterRenderOptions,
  type ReporterSnapshot,
} from './reporters/MarkdownReporter.js';
export { TraceStore } from './store/TraceStore.js';
export {
  LocalReportFileWriter,
  ProfilerTools,
  withProfilerTools,
  type CleanupResult,
  type DshProfilerExecution,
  type DshProfilerHost,
  type DshProfilerToolDefinition,
  type ExportResult,
  type ProfilerDisposer,
  type ProfilerInvocationContext,
  type ProfilerResetDependencies,
  type ProfilerSessionReader,
  type ProfilerSummaryResult,
  type RegistrationResult,
  type ReportFileWriter,
  type ReportFormat,
  type ResetResult,
  type SessionResetter,
} from './tools/ProfilerTools.js';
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
