import { describe, it, expect, beforeAll } from 'vitest';
import { initDatabase, saveProviderConfig, getAllProviderConfigs, createApiKey } from '../src/core/database.js';
import config from '../src/config/index.js';

describe('Global SQLite Database', () => {
  beforeAll(async () => {
    // initialize in-memory SQLite (sql.js defaults to in-memory)
    await initDatabase();
  });

  it('securely manages and persists API Keys', () => {
    const keyData = createApiKey({ name: 'CI/CD Key', team: 'Backend', max_tokens_per_minute: 50000 });
    expect(keyData).toBeDefined();
    expect(keyData.rawKey).toMatch(/^nb-/);
    expect(keyData.id).toBeDefined();
  });

  it('handles provider Hot-Swapping seamlessly', () => {
    const dummyKey = 'sk-test-hot-swap-123';
    // By default enabled might be false or missing
    expect(config.providers.openai.apiKey).not.toBe(dummyKey);

    // Save configuration updates the Database AND hot-swaps memory
    const success = saveProviderConfig('openai', dummyKey, 'https://test.api/v1', 1);
    expect(success).toBe(true);

    // Validate memory was hot swapped
    expect(config.providers.openai.apiKey).toBe(dummyKey);
    expect(config.providers.openai.baseUrl).toBe('https://test.api/v1');
    expect(config.providers.openai.enabled).toBe(true);

    // Validate database persistence
    const configs = getAllProviderConfigs();
    const openaiConf = configs.find(c => c.provider === 'openai');
    expect(openaiConf).toBeDefined();
    expect(openaiConf.api_key).toBe(dummyKey);
  });
});
