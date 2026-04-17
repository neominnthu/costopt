import config from '../config/index.js';

export async function complete(options) {
  const { model, messages, max_tokens, temperature, stream } = options;
  const apiKey = config.providers.mistral.apiKey;

  if (!apiKey) {
    throw new Error('Mistral API Key is not configured');
  }

  const payload = {
    model,
    messages,
    max_tokens: max_tokens || 4096,
    temperature: temperature !== undefined ? temperature : 0.7,
    stream: stream || false,
  };

  const start = Date.now();
  const response = await fetch('https://api.mistral.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.text();
    throw new Error(`Provider mistral returned ${response.status}: ${errorData}`);
  }

  // Handle streaming directly
  if (stream) {
    return { stream: response.body };
  }

  const json = await response.json();
  const latency = Date.now() - start;

  return {
    raw: json,
    messages: [json.choices[0].message], // OpenAI compatible format
    inputTokens: json.usage?.prompt_tokens || 0,
    outputTokens: json.usage?.completion_tokens || 0,
    latency,
  };
}

export async function checkHealth() {
  if (!config.providers.mistral.apiKey) {
    return { status: 'unconfigured', message: 'Missing API Key' };
  }
  try {
    const response = await fetch('https://api.mistral.ai/v1/models', {
      headers: { 'Authorization': `Bearer ${config.providers.mistral.apiKey}` },
    });
    return response.ok ? { status: 'healthy', latency: 0 } : { status: 'degraded', message: `HTTP ${response.status}` };
  } catch (error) {
    return { status: 'down', message: error.message };
  }
}

export default { complete, checkHealth };
