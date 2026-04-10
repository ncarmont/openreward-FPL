/**
 * Approximate OpenRouter list prices ($/1M tokens). Rates change; treat as estimates.
 * @see https://openrouter.ai/models
 */
export type ModelPricing = { inputPerM: number; outputPerM: number };

const DEFAULT: ModelPricing = { inputPerM: 0.3, outputPerM: 2.0 };

const BY_ID: Record<string, ModelPricing> = {
  "mistralai/mistral-small-2603": { inputPerM: 0.1, outputPerM: 0.3 },
  "qwen/qwen3.5-27b": { inputPerM: 0.195, outputPerM: 1.56 },
  "google/gemini-3-flash-preview": { inputPerM: 0.1, outputPerM: 0.4 },
  "google/gemini-2.5-flash": { inputPerM: 0.075, outputPerM: 0.3 },
  "google/gemini-2.5-pro": { inputPerM: 1.25, outputPerM: 10.0 },
  "openai/gpt-4o": { inputPerM: 2.5, outputPerM: 10.0 },
  "anthropic/claude-3.5-sonnet": { inputPerM: 3.0, outputPerM: 15.0 },
  "deepseek/deepseek-chat-v3-0324": { inputPerM: 0.27, outputPerM: 1.1 },
};

export function getModelPricing(modelId: string): ModelPricing {
  return BY_ID[modelId] ?? DEFAULT;
}

/** Estimated USD for OpenRouter usage only (not OpenReward / hosting). */
export function estimateOpenRouterCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const p = getModelPricing(modelId);
  return (promptTokens * p.inputPerM + completionTokens * p.outputPerM) / 1_000_000;
}

export function formatUsd(n: number): string {
  if (n < 0.0001) return "< $0.0001";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}
