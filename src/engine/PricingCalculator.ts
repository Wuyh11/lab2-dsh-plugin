import { DEFAULT_MODEL_PRICING } from '../config.js';
import type { ModelPricing, TokenUsage } from '../types.js';

export interface PriceQuote {
  readonly costUsd: number;
  readonly knownPrice: boolean;
}

export class PricingCalculator {
  constructor(private readonly pricing: Readonly<Record<string, ModelPricing>> = DEFAULT_MODEL_PRICING) {}

  calculate(model: string, usage: TokenUsage): PriceQuote {
    const price = Object.hasOwn(this.pricing, model) ? this.pricing[model] : undefined;
    if (!price) return { costUsd: 0, knownPrice: false };

    const { inputTokens, outputTokens, cacheHitTokens = 0 } = usage;
    if (![inputTokens, outputTokens, cacheHitTokens].every(n => Number.isSafeInteger(n) && n >= 0)
      || cacheHitTokens > inputTokens) {
      throw new RangeError('Invalid token usage');
    }

    // Hits are already part of inputTokens. Keep sub-cent precision across calls.
    const misses = inputTokens - cacheHitTokens;
    const costUsd = (
      misses * price.inputPerMillion
      + cacheHitTokens * (price.cacheHitPerMillion ?? price.inputPerMillion)
      + outputTokens * price.outputPerMillion
    ) / 1_000_000;
    return { costUsd, knownPrice: true };
  }

  /** Pass directly to LlmCollector; an unpriced call must not look like a free one. */
  readonly calculateCost = (model: string, usage: TokenUsage): number | undefined => {
    const quote = this.calculate(model, usage);
    return quote.knownPrice ? quote.costUsd : undefined;
  };
}
