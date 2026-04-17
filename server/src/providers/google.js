/**
 * NexusBroker — Provider Adapter: Google Gemini
 * Handles communication with Google's Generative Language API.
 */
import config from '../config/index.js';

export const PROVIDER_NAME = 'google';

/**
 * Transform from OpenAI-compatible format to Google Gemini API format
 */
export function transformRequest(brokerRequest) {
  const contents = [];
  let systemInstruction = null;

  for (const msg of brokerRequest.messages || []) {
    if (msg.role === 'system') {
      systemInstruction = { parts: [{ text: msg.content }] };
    } else {
      contents.push({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) }],
      });
    }
  }

  const generationConfig = {};
  if (brokerRequest.temperature !== undefined) generationConfig.temperature = brokerRequest.temperature;
  if (brokerRequest.max_tokens !== undefined) generationConfig.maxOutputTokens = brokerRequest.max_tokens;
  if (brokerRequest.top_p !== undefined) generationConfig.topP = brokerRequest.top_p;
  if (brokerRequest.stop) generationConfig.stopSequences = brokerRequest.stop;

  return {
    contents,
    systemInstruction,
    generationConfig: Object.keys(generationConfig).length > 0 ? generationConfig : undefined,
  };
}

/**
 * Send a completion request to Google Gemini
 */
export async function complete(brokerRequest, signal) {
  const payload = transformRequest(brokerRequest);
  const model = brokerRequest.model;
  const isStreaming = brokerRequest.stream;

  const action = isStreaming ? 'streamGenerateContent' : 'generateContent';
  const streamParam = isStreaming ? '&alt=sse' : '';
  const url = `${config.providers.google.baseUrl}/models/${model}:${action}?key=${config.providers.google.apiKey}${streamParam}`;

  const response = await fetch(url, {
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
  return transformResponse(data, model);
}

/**
 * Transform Google Gemini response to OpenAI-compatible format
 */
export function transformResponse(data, model) {
  const candidate = data.candidates?.[0];
  const content = candidate?.content?.parts?.map(p => p.text).join('') || '';

  return {
    id: `gemini-${Date.now()}`,
    provider: PROVIDER_NAME,
    model: model,
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content,
      },
      finish_reason: candidate?.finishReason === 'STOP' ? 'stop' : (candidate?.finishReason || 'stop'),
    }],
    usage: {
      prompt_tokens: data.usageMetadata?.promptTokenCount || 0,
      completion_tokens: data.usageMetadata?.candidatesTokenCount || 0,
      total_tokens: data.usageMetadata?.totalTokenCount || 0,
    },
    created: Math.floor(Date.now() / 1000),
  };
}

/**
 * Health check
 */
export async function healthCheck() {
  try {
    const url = `${config.providers.google.baseUrl}/models?key=${config.providers.google.apiKey}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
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
