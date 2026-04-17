/**
 * NexusBroker — Provider Adapter: Ollama (Local)
 * Handles communication with locally-hosted Ollama models.
 * Uses the OpenAI-compatible /v1/chat/completions endpoint.
 */
import config from '../config/index.js';

export const PROVIDER_NAME = 'ollama';

/**
 * Transform request (Ollama supports OpenAI format natively)
 */
export function transformRequest(brokerRequest) {
  return {
    model: brokerRequest.model,
    messages: brokerRequest.messages,
    temperature: brokerRequest.temperature,
    stream: brokerRequest.stream || false,
    options: {
      num_predict: brokerRequest.max_tokens,
      top_p: brokerRequest.top_p,
      stop: brokerRequest.stop,
    },
  };
}

/**
 * Send a completion request to Ollama
 */
export async function complete(brokerRequest, signal) {
  const payload = transformRequest(brokerRequest);
  const isStreaming = payload.stream;

  // Use Ollama's OpenAI-compatible endpoint
  const response = await fetch(`${config.providers.ollama.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new ProviderError(PROVIDER_NAME, response.status, errorBody);
  }

  if (isStreaming) {
    return { stream: response.body, headers: response.headers };
  }

  const data = await response.json();
  return transformResponse(data);
}

/**
 * Transform Ollama response to unified format
 */
export function transformResponse(data) {
  return {
    id: data.id || `ollama-${Date.now()}`,
    provider: PROVIDER_NAME,
    model: data.model,
    choices: data.choices?.map(c => ({
      index: c.index,
      message: c.message,
      finish_reason: c.finish_reason || 'stop',
    })) || [{
      index: 0,
      message: { role: 'assistant', content: data.message?.content || '' },
      finish_reason: 'stop',
    }],
    usage: {
      prompt_tokens: data.usage?.prompt_tokens || data.prompt_eval_count || 0,
      completion_tokens: data.usage?.completion_tokens || data.eval_count || 0,
      total_tokens: data.usage?.total_tokens || (data.prompt_eval_count || 0) + (data.eval_count || 0),
    },
    created: data.created || Math.floor(Date.now() / 1000),
  };
}

/**
 * Health check — list available models
 */
export async function healthCheck() {
  try {
    const response = await fetch(`${config.providers.ollama.baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      const data = await response.json();
      return { healthy: true, models: data.models?.map(m => m.name) || [] };
    }
    return { healthy: false, status: response.status };
  } catch (err) {
    return { healthy: false, error: err.message };
  }
}

class ProviderError extends Error {
  constructor(provider, status, body) {
    super(`Provider ${provider} returned ${status}: ${body}`);
    this.name = 'ProviderError';
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}

export default { PROVIDER_NAME, complete, transformRequest, transformResponse, healthCheck };
