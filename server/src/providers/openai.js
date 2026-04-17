/**
 * NexusBroker — Provider Adapter: OpenAI
 * Handles communication with OpenAI-compatible APIs (including Azure, OpenRouter, etc.)
 */
import config from '../config/index.js';

export const PROVIDER_NAME = 'openai';

/**
 * Transform NexusBroker request to OpenAI format
 */
export function transformRequest(brokerRequest) {
  return {
    model: brokerRequest.model,
    messages: brokerRequest.messages,
    temperature: brokerRequest.temperature,
    max_tokens: brokerRequest.max_tokens,
    top_p: brokerRequest.top_p,
    frequency_penalty: brokerRequest.frequency_penalty,
    presence_penalty: brokerRequest.presence_penalty,
    stop: brokerRequest.stop,
    stream: brokerRequest.stream || false,
    tools: brokerRequest.tools,
    tool_choice: brokerRequest.tool_choice,
    response_format: brokerRequest.response_format,
    seed: brokerRequest.seed,
    n: brokerRequest.n,
  };
}

/**
 * Send a completion request to OpenAI
 */
export async function complete(brokerRequest, signal) {
  const payload = transformRequest(brokerRequest);
  const isStreaming = payload.stream;

  const response = await fetch(`${config.providers.openai.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.providers.openai.apiKey}`,
    },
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
 * Transform OpenAI response to NexusBroker unified format
 */
export function transformResponse(data) {
  return {
    id: data.id,
    provider: PROVIDER_NAME,
    model: data.model,
    choices: data.choices?.map(c => ({
      index: c.index,
      message: c.message,
      finish_reason: c.finish_reason,
    })),
    usage: {
      prompt_tokens: data.usage?.prompt_tokens || 0,
      completion_tokens: data.usage?.completion_tokens || 0,
      total_tokens: data.usage?.total_tokens || 0,
    },
    created: data.created,
    system_fingerprint: data.system_fingerprint,
  };
}

/**
 * Health check
 */
export async function healthCheck() {
  try {
    const response = await fetch(`${config.providers.openai.baseUrl}/models`, {
      headers: { 'Authorization': `Bearer ${config.providers.openai.apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    return { healthy: response.ok, status: response.status };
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
