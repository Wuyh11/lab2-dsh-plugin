import type {
  ModelPricing,
  PartialProfilerConfig,
  ProfilerConfig,
} from './types.js';

export const DEFAULT_MODEL_PRICING: Readonly<Record<string, ModelPricing>> = Object.freeze({
  'deepseek-chat': Object.freeze({
    inputPerMillion: 0.27,
    outputPerMillion: 1.1,
    cacheHitPerMillion: 0.07,
  }),
  'deepseek-flash': Object.freeze({
    inputPerMillion: 0.14,
    outputPerMillion: 0.28,
    cacheHitPerMillion: 0.014,
  }),
  'deepseek-reasoner': Object.freeze({
    inputPerMillion: 0.55,
    outputPerMillion: 2.19,
    cacheHitPerMillion: 0.14,
  }),
  'deepseek-coder': Object.freeze({
    inputPerMillion: 0.14,
    outputPerMillion: 0.28,
    cacheHitPerMillion: 0.014,
  }),
});

export const DEFAULT_PROFILER_CONFIG: ProfilerConfig = Object.freeze({
  enabled: true,
  budget: Object.freeze({
    warnUsd: 0.5,
    maxUsd: 2.0,
  }),
  loopGuard: Object.freeze({
    maxConsecutiveRepeats: 3,
    action: 'deny',
  }),
  contextWarningRatio: 0.8,
  contextWindowTokens: 128_000,
  maxSpansPerSession: 2_000,
  pricing: DEFAULT_MODEL_PRICING,
});

function assertFiniteNumber(value: number, fieldName: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`${fieldName} must be a finite number`);
  }
}

function validateModelPricing(model: string, pricing: ModelPricing): ModelPricing {
  assertFiniteNumber(pricing.inputPerMillion, `pricing.${model}.inputPerMillion`);
  assertFiniteNumber(pricing.outputPerMillion, `pricing.${model}.outputPerMillion`);
  if (pricing.inputPerMillion < 0 || pricing.outputPerMillion < 0) {
    throw new RangeError(`pricing.${model} rates must be non-negative`);
  }
  if (pricing.cacheHitPerMillion !== undefined) {
    assertFiniteNumber(pricing.cacheHitPerMillion, `pricing.${model}.cacheHitPerMillion`);
    if (pricing.cacheHitPerMillion < 0) {
      throw new RangeError(`pricing.${model}.cacheHitPerMillion must be non-negative`);
    }
  }
  return Object.freeze({
    inputPerMillion: pricing.inputPerMillion,
    outputPerMillion: pricing.outputPerMillion,
    ...(pricing.cacheHitPerMillion !== undefined
      ? { cacheHitPerMillion: pricing.cacheHitPerMillion }
      : {}),
  });
}

export function resolveConfig(partial?: PartialProfilerConfig): ProfilerConfig {
  const enabled = partial?.enabled ?? DEFAULT_PROFILER_CONFIG.enabled;

  const warnUsd = partial?.budget?.warnUsd ?? DEFAULT_PROFILER_CONFIG.budget.warnUsd;
  const maxUsd = partial?.budget?.maxUsd ?? DEFAULT_PROFILER_CONFIG.budget.maxUsd;
  const maxTokens = partial?.budget?.maxTokens ?? DEFAULT_PROFILER_CONFIG.budget.maxTokens;

  assertFiniteNumber(warnUsd, 'budget.warnUsd');
  assertFiniteNumber(maxUsd, 'budget.maxUsd');
  if (warnUsd < 0) {
    throw new RangeError('budget.warnUsd must be non-negative');
  }
  if (maxUsd <= 0) {
    throw new RangeError('budget.maxUsd must be greater than 0');
  }
  if (warnUsd > maxUsd) {
    throw new RangeError('budget.warnUsd must not exceed budget.maxUsd');
  }
  if (maxTokens !== undefined) {
    assertFiniteNumber(maxTokens, 'budget.maxTokens');
    if (!Number.isInteger(maxTokens) || maxTokens <= 0) {
      throw new RangeError('budget.maxTokens must be a positive integer');
    }
  }

  const maxConsecutiveRepeats =
    partial?.loopGuard?.maxConsecutiveRepeats ??
    DEFAULT_PROFILER_CONFIG.loopGuard.maxConsecutiveRepeats;
  const action = partial?.loopGuard?.action ?? DEFAULT_PROFILER_CONFIG.loopGuard.action;

  assertFiniteNumber(maxConsecutiveRepeats, 'loopGuard.maxConsecutiveRepeats');
  if (!Number.isInteger(maxConsecutiveRepeats) || maxConsecutiveRepeats < 1) {
    throw new RangeError('loopGuard.maxConsecutiveRepeats must be an integer >= 1');
  }
  if (action !== 'warn' && action !== 'deny') {
    throw new RangeError("loopGuard.action must be 'warn' or 'deny'");
  }

  const contextWarningRatio =
    partial?.contextWarningRatio ?? DEFAULT_PROFILER_CONFIG.contextWarningRatio;
  assertFiniteNumber(contextWarningRatio, 'contextWarningRatio');
  if (contextWarningRatio <= 0 || contextWarningRatio > 1) {
    throw new RangeError('contextWarningRatio must be in (0, 1]');
  }

  const contextWindowTokens =
    partial?.contextWindowTokens ?? DEFAULT_PROFILER_CONFIG.contextWindowTokens;
  assertFiniteNumber(contextWindowTokens, 'contextWindowTokens');
  if (!Number.isInteger(contextWindowTokens) || contextWindowTokens <= 0) {
    throw new RangeError('contextWindowTokens must be a positive integer');
  }

  const maxSpansPerSession =
    partial?.maxSpansPerSession ?? DEFAULT_PROFILER_CONFIG.maxSpansPerSession;
  assertFiniteNumber(maxSpansPerSession, 'maxSpansPerSession');
  if (!Number.isInteger(maxSpansPerSession) || maxSpansPerSession <= 0) {
    throw new RangeError('maxSpansPerSession must be a positive integer');
  }

  const reportDir = partial?.reportDir;
  if (reportDir !== undefined && (typeof reportDir !== 'string' || reportDir.trim().length === 0)) {
    throw new RangeError('reportDir must be a non-empty string when provided');
  }

  const mergedPricing: Record<string, ModelPricing> = { ...DEFAULT_MODEL_PRICING };
  if (partial?.pricing) {
    for (const [model, modelPricing] of Object.entries(partial.pricing)) {
      mergedPricing[model] = validateModelPricing(model, modelPricing);
    }
  }

  return Object.freeze({
    enabled,
    budget: Object.freeze({
      warnUsd,
      maxUsd,
      ...(maxTokens !== undefined ? { maxTokens } : {}),
    }),
    loopGuard: Object.freeze({
      maxConsecutiveRepeats,
      action,
    }),
    contextWarningRatio,
    contextWindowTokens,
    maxSpansPerSession,
    ...(reportDir !== undefined ? { reportDir: reportDir.trim() } : {}),
    pricing: Object.freeze(mergedPricing),
  });
}
