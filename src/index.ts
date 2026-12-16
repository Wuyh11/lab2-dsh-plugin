import { LlmCollector } from './collectors/LlmCollector.js';
import { ToolCollector } from './collectors/ToolCollector.js';
import { resolveConfig } from './config.js';
import { PreExecuteMiddleware } from './engine/PreExecuteMiddleware.js';
import { PricingCalculator } from './engine/PricingCalculator.js';
import { TraceStore } from './store/TraceStore.js';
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
export const inject = {
  optional: ['tools', 'logger'],
} as const;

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

  return {
    store,
    pricing,
    toolCollector,
    llmCollector,
    preExecute,
    onPreExecute: preExecute.onPreExecute,
    onToolExecute: (exec, next) => toolCollector.onExecute(exec, next),
    onLlmResponse: (event) => llmCollector.onResponse(event),
    getSessionSnapshot: (sessionId) => store.getSessionSnapshot(sessionId),
    resetSession: preExecute.resetSession,
    onDispose: preExecute.onDispose,
  };
}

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

  const runtime: ProfilerRuntimeModules = modules ?? createDefaultRuntime(config);
  let active = true;

  const disposeEffect = ctx.effect(() => {
    const disposables: Disposable[] = [];

    if (runtime.onPreExecute) {
      const handler = runtime.onPreExecute;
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

    if (runtime.onToolExecute) {
      const handler = runtime.onToolExecute;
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

    if (runtime.tools && ctx.tools) {
      for (const tool of runtime.tools) {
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
