/**
 * NexusBroker — Model Pricing Registry
 * Real-time pricing data for all supported models.
 * Prices are in USD per 1 million tokens.
 */

const MODEL_PRICING = {
  // ─── OpenAI ───
  'gpt-4o': { provider: 'openai', inputPer1M: 2.50, outputPer1M: 10.00, tier: 'premium', contextWindow: 128000 },
  'gpt-4o-2024-11-20': { provider: 'openai', inputPer1M: 2.50, outputPer1M: 10.00, tier: 'premium', contextWindow: 128000 },
  'gpt-4o-mini': { provider: 'openai', inputPer1M: 0.15, outputPer1M: 0.60, tier: 'economy', contextWindow: 128000 },
  'gpt-4o-mini-2024-07-18': { provider: 'openai', inputPer1M: 0.15, outputPer1M: 0.60, tier: 'economy', contextWindow: 128000 },
  'gpt-4-turbo': { provider: 'openai', inputPer1M: 10.00, outputPer1M: 30.00, tier: 'frontier', contextWindow: 128000 },
  'gpt-4': { provider: 'openai', inputPer1M: 30.00, outputPer1M: 60.00, tier: 'frontier', contextWindow: 8192 },
  'gpt-3.5-turbo': { provider: 'openai', inputPer1M: 0.50, outputPer1M: 1.50, tier: 'economy', contextWindow: 16384 },
  'o1': { provider: 'openai', inputPer1M: 15.00, outputPer1M: 60.00, tier: 'frontier', contextWindow: 200000 },
  'o1-mini': { provider: 'openai', inputPer1M: 3.00, outputPer1M: 12.00, tier: 'premium', contextWindow: 128000 },
  'o3-mini': { provider: 'openai', inputPer1M: 1.10, outputPer1M: 4.40, tier: 'premium', contextWindow: 200000 },

  // ─── Anthropic ───
  'claude-3-5-sonnet-20241022': { provider: 'anthropic', inputPer1M: 3.00, outputPer1M: 15.00, tier: 'premium', contextWindow: 200000 },
  'claude-3-5-haiku-20241022': { provider: 'anthropic', inputPer1M: 0.80, outputPer1M: 4.00, tier: 'economy', contextWindow: 200000 },
  'claude-3-opus-20240229': { provider: 'anthropic', inputPer1M: 15.00, outputPer1M: 75.00, tier: 'frontier', contextWindow: 200000 },
  'claude-3-haiku-20240307': { provider: 'anthropic', inputPer1M: 0.25, outputPer1M: 1.25, tier: 'economy', contextWindow: 200000 },
  'claude-sonnet-4-20250514': { provider: 'anthropic', inputPer1M: 3.00, outputPer1M: 15.00, tier: 'premium', contextWindow: 200000 },
  'claude-haiku-3-5': { provider: 'anthropic', inputPer1M: 0.80, outputPer1M: 4.00, tier: 'economy', contextWindow: 200000 },

  // ─── Google ───
  'gemini-2.0-flash': { provider: 'google', inputPer1M: 0.10, outputPer1M: 0.40, tier: 'economy', contextWindow: 1048576 },
  'gemini-2.0-flash-lite': { provider: 'google', inputPer1M: 0.075, outputPer1M: 0.30, tier: 'budget', contextWindow: 1048576 },
  'gemini-1.5-pro': { provider: 'google', inputPer1M: 1.25, outputPer1M: 5.00, tier: 'premium', contextWindow: 2097152 },
  'gemini-1.5-flash': { provider: 'google', inputPer1M: 0.075, outputPer1M: 0.30, tier: 'economy', contextWindow: 1048576 },

  // ─── Groq (LPU) ───
  'llama3-8b-8192': { provider: 'groq', inputPer1M: 0.05, outputPer1M: 0.05, tier: 'economy', contextWindow: 8192 },
  'llama3-70b-8192': { provider: 'groq', inputPer1M: 0.59, outputPer1M: 0.79, tier: 'premium', contextWindow: 8192 },
  'mixtral-8x7b-32768': { provider: 'groq', inputPer1M: 0.24, outputPer1M: 0.24, tier: 'economy', contextWindow: 32768 },

  // ─── Mistral ───
  'mistral-large-latest': { provider: 'mistral', inputPer1M: 2.00, outputPer1M: 6.00, tier: 'premium', contextWindow: 131000 },
  'mistral-small-latest': { provider: 'mistral', inputPer1M: 0.20, outputPer1M: 0.60, tier: 'economy', contextWindow: 32000 },

  // ─── Ollama (Local / Free) ───
  'llama3': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 8192 },
  'llama3.1': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 131072 },
  'llama3.2': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 131072 },
  'mistral': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 32768 },
  'mixtral': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 32768 },
  'codellama': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 16384 },
  'phi3': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 128000 },
  'qwen2.5': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 131072 },
  'deepseek-r1': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 65536 },
  'gemma2': { provider: 'ollama', inputPer1M: 0.00, outputPer1M: 0.00, tier: 'local', contextWindow: 8192 },
};

/** Tier ordering from cheapest to most expensive */
const TIER_ORDER = ['local', 'budget', 'economy', 'premium', 'frontier'];

/**
 * Get pricing for a specific model
 */
export function getModelPricing(modelId) {
  // Direct match
  if (MODEL_PRICING[modelId]) return { modelId, ...MODEL_PRICING[modelId] };

  // Fuzzy match: check if any key starts with or contains the model name
  const normalized = modelId.toLowerCase();
  for (const [key, value] of Object.entries(MODEL_PRICING)) {
    if (normalized.startsWith(key) || key.startsWith(normalized)) {
      return { modelId: key, ...value };
    }
  }

  // Default unknown model with conservative pricing
  return {
    modelId,
    provider: 'unknown',
    inputPer1M: 5.00,
    outputPer1M: 15.00,
    tier: 'premium',
    contextWindow: 8192,
  };
}

/**
 * Calculate cost for a given token count
 */
export function calculateCost(modelId, inputTokens, outputTokens) {
  const pricing = getModelPricing(modelId);
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPer1M;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M;
  return {
    inputCost,
    outputCost,
    totalCost: inputCost + outputCost,
    pricing,
  };
}

/**
 * Get all models for a specific provider
 */
export function getModelsByProvider(provider) {
  return Object.entries(MODEL_PRICING)
    .filter(([, v]) => v.provider === provider)
    .map(([k, v]) => ({ modelId: k, ...v }));
}

/**
 * Get all models sorted by cost (cheapest first)
 */
export function getModelsByTier(tier) {
  return Object.entries(MODEL_PRICING)
    .filter(([, v]) => v.tier === tier)
    .map(([k, v]) => ({ modelId: k, ...v }))
    .sort((a, b) => a.inputPer1M - b.inputPer1M);
}

/**
 * Get the cheapest model that matches a given provider filter
 */
export function getCheapestModel(providerFilter = null) {
  let entries = Object.entries(MODEL_PRICING);
  if (providerFilter) {
    entries = entries.filter(([, v]) => v.provider === providerFilter);
  }
  entries.sort((a, b) => (a[1].inputPer1M + a[1].outputPer1M) - (b[1].inputPer1M + b[1].outputPer1M));
  if (entries.length === 0) return null;
  const [k, v] = entries[0];
  return { modelId: k, ...v };
}

/**
 * Get all pricing data
 */
export function getAllPricing() {
  return Object.entries(MODEL_PRICING).map(([k, v]) => ({ modelId: k, ...v }));
}

export { MODEL_PRICING, TIER_ORDER };
