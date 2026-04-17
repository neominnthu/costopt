import { describe, it, expect, beforeAll } from 'vitest';
import { checkRateLimit, checkBudget } from '../src/security/rateLimiter.js';
import { maskMessages } from '../src/security/piiMasker.js';
import { initDatabase } from '../src/core/database.js';

describe('NexusBroker Security Suite — Threat & Budget Control', () => {
  beforeAll(async () => {
    await initDatabase();
  });
  
  describe('Rate Limitor & Budget Enforcement', () => {
    it('Budget Enforcement — Should block when monthly limit is 0', async () => {
      const apiKeyId = 'test-key-exhausted';
      const keyConfig = {
        max_monthly_budget_usd: 0
      };
      
      const result = await checkBudget(apiKeyId, 0.01, keyConfig);
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Monthly budget exhausted');
    });

    it('Budget Enforcement — Should allow when within limits', async () => {
      const apiKeyId = 'test-key-ok';
      const keyConfig = {
        max_daily_budget_usd: 100,
        max_monthly_budget_usd: 1000
      };
      
      const result = await checkBudget(apiKeyId, 0.01, keyConfig);
      expect(result.allowed).toBe(true);
    });

    it('Rate Limiting — Should allow requests under threshold', async () => {
      const apiKeyId = 'test-key-rl';
      const maxTPM = 1000;
      
      const result = await checkRateLimit(apiKeyId, 50, { max_tokens_per_minute: maxTPM });
      expect(result.allowed).toBe(true);
      // Fails open in unit tests without Redis
      expect(result.remaining).toBe(999999); 
    });
  });

  describe('PII Defense Engine', () => {
    it('Email Masking — Should replace email with semantic token', () => {
      const messages = [{ role: 'user', content: 'Contact me at support@nexusbroker.corp for more info' }];
      const { messages: masked, totalDetections } = maskMessages(messages);
      
      expect(masked[0].content).toContain('<EMAIL_');
      expect(masked[0].content).not.toContain('support@nexusbroker.corp');
      expect(totalDetections).toBeGreaterThan(0);
    });

    it('Sensitive ID Masking — Should catch SSN-like patterns', () => {
      const messages = [{ role: 'user', content: 'My number is 123-45-6789' }];
      const { messages: masked, totalDetections } = maskMessages(messages);
      
      expect(masked[0].content).toContain('<SSN_');
      expect(totalDetections).toBeGreaterThan(0);
    });

    it('Composition — Should mask multiple PII types in one prompt', () => {
      const messages = [{ role: 'user', content: 'Call John at (555) 555-0199 or email john@doe.com' }];
      const { messages: masked, totalDetections } = maskMessages(messages);
      
      expect(masked[0].content).toContain('<PHONE_');
      expect(masked[0].content).toContain('<EMAIL_');
      expect(totalDetections).toBe(2);
    });
  });
});
