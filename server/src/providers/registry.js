/**
 * NexusBroker — Provider Registry
 * Centralized registry that maps model names to their provider adapters.
 * Handles provider selection, failover, and health monitoring.
 */
import * as openaiAdapter from './openai.js';
import * as anthropicAdapter from './anthropic.js';
import * as googleAdapter from './google.js';
import * as ollamaAdapter from './ollama.js';
import * as groqAdapter from './groq.js';
import * as mistralAdapter from './mistral.js';
import { getModelPricing } from '../config/pricing.js';
import config from '../config/index.js';

const adapters = {
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  google: googleAdapter,
  ollama: ollamaAdapter,
  groq: groqAdapter,
  mistral: mistralAdapter,
};

// Track provider health in-memory for fast failover decisions
const providerStatus = {
  openai: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
  anthropic: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
  google: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
  ollama: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
  groq: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
  mistral: { healthy: true, consecutiveErrors: 0, lastError: null, lastCheck: null },
};

/**
 * Get the adapter for a given model
 */
export function getProviderForModel(modelId) {
  const pricing = getModelPricing(modelId);
  const provider = pricing.provider;

  if (provider === 'unknown') {
    // Try to infer from model name patterns
    if (modelId.startsWith('gpt-') || modelId.startsWith('o1') || modelId.startsWith('o3')) return 'openai';
    if (modelId.startsWith('claude')) return 'anthropic';
    if (modelId.startsWith('gemini')) return 'google';
    if (modelId.startsWith('mixtral') || modelId.includes('groq')) return 'groq';
    if (modelId.startsWith('mistral')) return 'mistral';
    // Default to ollama for unknown models (likely local)
    return 'ollama';
  }

  return provider;
}

/**
 * Get the adapter instance for a provider
 */
export function getAdapter(providerName) {
  const adapter = adapters[providerName];
  if (!adapter) throw new Error(`Unknown provider: ${providerName}`);
  return adapter;
}

/**
 * Check if a provider is configured (has API keys)
 */
export function isProviderConfigured(providerName) {
  switch (providerName) {
    case 'openai': return !!config.providers.openai.apiKey;
    case 'anthropic': return !!config.providers.anthropic.apiKey;
    case 'google': return !!config.providers.google.apiKey;
    case 'groq': return !!config.providers.groq.apiKey;
    case 'mistral': return !!config.providers.mistral.apiKey;
    case 'ollama': return true; // always available if running
    default: return false;
  }
}

/**
 * Send a completion request to the correct provider
 */
export async function complete(brokerRequest, signal) {
  const provider = brokerRequest._provider || getProviderForModel(brokerRequest.model);
  const adapter = getAdapter(provider);

  if (!isProviderConfigured(provider)) {
    throw new Error(`Provider '${provider}' is not configured. Set the appropriate API key in .env`);
  }

  const startTime = Date.now();

  try {
    const result = await adapter.complete(brokerRequest, signal);
    const latency = Date.now() - startTime;

    // Reset error counter on success
    providerStatus[provider].healthy = true;
    providerStatus[provider].consecutiveErrors = 0;
    providerStatus[provider].lastCheck = new Date().toISOString();

    return {
      ...result,
      _meta: {
        provider,
        latencyMs: latency,
        model: brokerRequest.model,
      },
    };
  } catch (err) {
    const latency = Date.now() - startTime;

    // Track failures
    providerStatus[provider].consecutiveErrors++;
    providerStatus[provider].lastError = err.message;
    providerStatus[provider].lastCheck = new Date().toISOString();

    if (providerStatus[provider].consecutiveErrors >= 5) {
      providerStatus[provider].healthy = false;
    }

    err._meta = { provider, latencyMs: latency, model: brokerRequest.model };
    throw err;
  }
}

/**
 * Get provider health status
 */
export function getProviderStatuses() {
  return { ...providerStatus };
}

/**
 * Run health checks on all configured providers
 */
export async function runHealthChecks() {
  const results = {};
  for (const [name, adapter] of Object.entries(adapters)) {
    if (isProviderConfigured(name)) {
      try {
        results[name] = await adapter.healthCheck();
        providerStatus[name].healthy = results[name].healthy;
        providerStatus[name].lastCheck = new Date().toISOString();
        if (results[name].healthy) {
          providerStatus[name].consecutiveErrors = 0;
        }
      } catch (err) {
        results[name] = { healthy: false, error: err.message };
        providerStatus[name].healthy = false;
        providerStatus[name].lastError = err.message;
      }
    } else {
      results[name] = { healthy: false, reason: 'not configured' };
    }
  }
  return results;
}

/**
 * List all available models across all configured providers
 */
export function listAvailableProviders() {
  return Object.entries(adapters)
    .filter(([name]) => isProviderConfigured(name))
    .map(([name]) => ({
      name,
      status: providerStatus[name],
    }));
}

export default {
  getProviderForModel,
  getAdapter,
  isProviderConfigured,
  complete,
  getProviderStatuses,
  runHealthChecks,
  listAvailableProviders,
};
