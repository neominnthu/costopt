/**
 * NexusBroker — Provider Adapter: Anthropic (Claude)
 * Handles communication with Anthropic's Messages API.
 */
import config from '../config/index.js';

export const PROVIDER_NAME = 'anthropic';

/**
 * Transform from OpenAI-compatible format to Anthropic Messages API format
 */
export function transformRequest(brokerRequest) {
  // Separate system message from user/assistant messages
  let system = '';
  const messages = [];

  for (const msg of brokerRequest.messages || []) {
    if (msg.role === 'system') {
      system += (system ? '\n' : '') + msg.content;
    } else {
      messages.push({
        role: msg.role === 'function' ? 'user' : msg.role,
        content: msg.content,
      });
    }
  }

  return {
    model: brokerRequest.model,
    messages,
    system: system || undefined,
    max_tokens: brokerRequest.max_tokens || 4096,
    temperature: brokerRequest.temperature,
    top_p: brokerRequest.top_p,
    stop_sequences: brokerRequest.stop,
    stream: brokerRequest.stream || false,
  };
}

/**
 * Send a completion request to Anthropic
 */
export async function complete(brokerRequest, signal) {
  const payload = transformRequest(brokerRequest);
  const isStreaming = payload.stream;

  const response = await fetch(`${config.providers.anthropic.baseUrl}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.providers.anthropic.apiKey,
      'anthropic-version': '2023-06-01',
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
 * Transform Anthropic response to OpenAI-compatible unified format
 */
export function transformResponse(data) {
  const content = data.content?.map(c => c.text).join('') || '';

  return {
    id: data.id,
    provider: PROVIDER_NAME,
    model: data.model,
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content,
      },
      finish_reason: data.stop_reason === 'end_turn' ? 'stop' : data.stop_reason,
    }],
    usage: {
      prompt_tokens: data.usage?.input_tokens || 0,
      completion_tokens: data.usage?.output_tokens || 0,
      total_tokens: (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0),
    },
    created: Math.floor(Date.now() / 1000),
  };
}

/**
 * Health check
 */
export async function healthCheck() {
  try {
    // Anthropic doesn't have a models endpoint; we just verify the key
    const response = await fetch(`${config.providers.anthropic.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.providers.anthropic.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-3-haiku-20240307',
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      }),
      signal: AbortSignal.timeout(10000),
    });
    return { healthy: response.ok || response.status === 400, status: response.status };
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
