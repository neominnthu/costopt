/**
 * NexusBroker Configuration Module
 * Centralized configuration with environment variable binding and validation.
 */
import { config as dotenvConfig } from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenvConfig({ path: resolve(__dirname, '../../.env') });
dotenvConfig({ path: resolve(__dirname, '../../.env.example') });

function env(key, fallback = undefined) {
  const val = process.env[key];
  if (val !== undefined && val !== '') return val;
  if (fallback !== undefined) return fallback;
  return undefined;
}

function envInt(key, fallback) {
  const raw = env(key, String(fallback));
  return parseInt(raw, 10);
}

function envFloat(key, fallback) {
  const raw = env(key, String(fallback));
  return parseFloat(raw);
}

function envBool(key, fallback) {
  const raw = env(key, String(fallback));
  return raw === 'true' || raw === '1';
}

const config = {
  server: {
    port: envInt('PORT', 3000),
    host: env('HOST', '0.0.0.0'),
    env: env('NODE_ENV', 'development'),
    logLevel: env('LOG_LEVEL', 'info'),
  },

  admin: {
    apiKey: env('ADMIN_API_KEY', 'nb-admin-change-me-in-production'),
  },

  providers: {
    openai: {
      apiKey: env('OPENAI_API_KEY', ''),
      baseUrl: env('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
    },
    anthropic: {
      apiKey: env('ANTHROPIC_API_KEY', ''),
      baseUrl: env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com/v1'),
    },
    google: {
      apiKey: env('GOOGLE_API_KEY', ''),
      baseUrl: env('GOOGLE_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta'),
    },
    ollama: {
      baseUrl: env('OLLAMA_BASE_URL', 'http://localhost:11434'),
    },
    groq: {
      apiKey: env('GROQ_API_KEY', ''),
      baseUrl: env('GROQ_BASE_URL', 'https://api.groq.com/openai/v1'),
    },
    mistral: {
      apiKey: env('MISTRAL_API_KEY', ''),
      baseUrl: env('MISTRAL_BASE_URL', 'https://api.mistral.ai/v1'),
    },
  },

  cache: {
    enabled: envBool('CACHE_ENABLED', true),
    semanticThreshold: envFloat('SEMANTIC_CACHE_THRESHOLD', 0.88),
    ttlSeconds: envInt('CACHE_TTL_SECONDS', 3600),
    maxEntries: envInt('CACHE_MAX_ENTRIES', 10000),
  },

  rateLimit: {
    globalTokensPerMinute: envInt('GLOBAL_TOKENS_PER_MINUTE', 1000000),
    defaultKeyTokensPerMinute: envInt('DEFAULT_KEY_TOKENS_PER_MINUTE', 100000),
    defaultKeyDailyBudgetUsd: envFloat('DEFAULT_KEY_DAILY_BUDGET_USD', 50.0),
  },

  security: {
    piiMaskingEnabled: envBool('PII_MASKING_ENABLED', true),
    auditLogEnabled: envBool('AUDIT_LOG_ENABLED', true),
  },

  compression: {
    enabled: envBool('PROMPT_COMPRESSION_ENABLED', true),
    thresholdTokens: envInt('COMPRESSION_THRESHOLD_TOKENS', 500),
  },
};

export default config;
