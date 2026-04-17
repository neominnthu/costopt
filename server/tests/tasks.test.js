import { describe, it, expect } from 'vitest';
import { maskMessagesTask, countTokensTask, compressTask } from '../src/workers/tasks.js';

describe('Worker Pool Pure CPU Tasks', () => {

  describe('PII Masking (maskMessagesTask)', () => {
    it('detects and masks sensitive email and credit card data', () => {
      const messages = [{ role: 'user', content: 'My email is john.doe@secret.com and my card is 4111222233334444.' }];
      const result = maskMessagesTask(messages);
      
      const maskedContent = result.maskedMessages[0].content;
      
      // Should not contain the original sensitive strings
      expect(maskedContent).not.toContain('john.doe@secret.com');
      expect(maskedContent).not.toContain('4111222233334444');
      
      // Should contain vault tokens
      expect(maskedContent).toMatch(/<V_EMAIL_[a-f0-9]+>/);
      expect(maskedContent).toMatch(/<V_CREDIT_CARD_[a-f0-9]+>/);
      
      // Verify vault has exact matches mapped
      const vaultKeys = Object.keys(result.session.vault);
      expect(vaultKeys.length).toBe(2);
      expect(Object.values(result.session.vault)).toContain('john.doe@secret.com');
      expect(result.session.metrics.detectCount).toBe(2);
      expect(result.session.metrics.highestSensitivity).toBe(1.0); // Credit card is 1.0
    });

    it('returns unmodified payload when no PII is present', () => {
      const messages = [{ role: 'user', content: 'What is the capital of France?' }];
      const result = maskMessagesTask(messages);
      expect(result.maskedMessages[0].content).toBe('What is the capital of France?');
      expect(result.session.metrics.detectCount).toBe(0);
    });
  });

  describe('Token Counting (countTokensTask)', () => {
    it('accurately counts BPE tokens with structural overhead', () => {
      const messages = [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Explain quantum computing.' }
      ];
      const count = countTokensTask(messages);
      // system msg: 4 + 1('system') + 5('You are a helpful assistant.') = 10
      // user msg: 4 + 1('user') + 3('Explain quantum computing.') = 8
      // completion framing: 3
      // Total approx: 21 tokens. Testing within margin of error.
      expect(count).toBeGreaterThan(15);
      expect(count).toBeLessThan(30);
    });
  });

  describe('Prompt Compression (compressTask)', () => {
    it('compresses a long prompt by removing stop words', () => {
      // Must be > 500 characters to trigger compression logic
      const longInput = 'This is a very long prompt containing absolutely a massive amount of stop words such as the a an and also further text to ensure the character limit exceeds five hundred characters. The quick brown fox jumps over the lazy dog repeatedly over and over again until the sun sets on the horizon. Here is some more meaningless filler text to bypass the length threshold in the function so we can actually see it strip out the unnecessary noise. '.repeat(5);
      
      const messages = [{ role: 'user', content: longInput }];
      const result = compressTask(messages);
      
      expect(result.tokensSaved).toBeGreaterThan(0);
      expect(result.compressedMessages[0].content.length).toBeLessThan(longInput.length);
      // Stop words like "the" in lowercase should be stripped
      expect(result.compressedMessages[0].content).not.toMatch(/\bthe\b/); 
    });

    it('ignores short prompts entirely to preserve coherence', () => {
      const shortInput = 'This is short and contains the word the.';
      const messages = [{ role: 'user', content: shortInput }];
      const result = compressTask(messages);
      
      expect(result.tokensSaved).toBe(0);
      expect(result.compressedMessages[0].content).toBe(shortInput);
    });
  });
});
