import { describe, it, expect, beforeAll } from 'vitest';
import { compressText } from '../src/cache/compression.js';
import { initDatabase } from '../src/core/database.js';
import config from '../src/config/index.js';

describe('NexusBroker Operations Optimization — Cache & Compression', () => {
  beforeAll(async () => {
    await initDatabase();
  });

  describe('Prompt Compression Engine', () => {
    it('Compression — Should reduce length of boilerplate-heavy text', () => {
      // Lower threshold for test
      const originalThreshold = config.compression.thresholdTokens;
      config.compression.thresholdTokens = 10; 

      const longText = `Basically, we are looking for a way to sort of kind of optimize our neural networks which are a type of artificial intelligence in a way that makes them fundamentally faster and better for the user experience. This text is now long enough.`;
      const { compressed, ratio } = compressText(longText, 0.5);
      
      config.compression.thresholdTokens = originalThreshold; // Restore

      expect(compressed.length).toBeLessThan(longText.length);
      expect(ratio).toBeLessThan(1.0);
    });

    it('Invariants — Should preserve technical keywords', () => {
      const codeText = "Use the function `calculate_quantum_flux(n=5)` with high precision. This is a longer text that definitely exceeds the 500 token threshold for compression tests.";
      const { compressed } = compressText(codeText, 0.5);
      
      expect(compressed).toContain('calculate_quantum_flux');
      expect(compressed).toContain('n=5');
    });
  });
});
