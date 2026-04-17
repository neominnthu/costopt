import config from '../config/index.js';

export async function complete(options) {
  const { model, messages, max_tokens, temperature, stream } = options;
  const apiKey = config.providers.groq.apiKey;

  if (!apiKey) {
    throw new Error('Groq API Key is not configured');
  }

  const payload = {
    model,
    messages,
    max_tokens: max_tokens || 4096,
    temperature: temperature !== undefined ? temperature : 0.7,
    stream: stream || false,
  };

  const start = Date.now();
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorData = await response.text();
    throw new Error(`Provider groq returned ${response.status}: ${errorData}`);
  }

  if (stream) {
    return { stream: response.body };
  }

  const json = await response.json();
  const latency = Date.now() - start;

  return {
    raw: json,
    messages: [json.choices[0].message],
    inputTokens: json.usage?.prompt_tokens || 0,
    outputTokens: json.usage?.completion_tokens || 0,
    latency,
  };
}

export async function checkHealth() {
  if (!config.providers.groq.apiKey) {
    return { status: 'unconfigured', message: 'Missing API Key' };
  }
  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { 'Authorization': `Bearer ${config.providers.groq.apiKey}` },
    });
    return response.ok ? { status: 'healthy', latency: 0 } : { status: 'degraded', message: `HTTP ${response.status}` };
  } catch (error) {
    return { status: 'down', message: error.message };
  }
}

export default { complete, checkHealth };
