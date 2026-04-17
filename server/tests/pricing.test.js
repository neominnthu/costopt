import { describe, it, expect } from 'vitest';
import { calculateCost, getModelPricing } from '../src/config/pricing.js';

describe('Pricing Module', () => {
  it('identifies model pricing correctly for known models', () => {
    const gpt4o = getModelPricing('gpt-4o');
    expect(gpt4o).toBeDefined();
    expect(gpt4o.provider).toBe('openai');
    expect(gpt4o.tier).toBe('premium');
    
    const claudeSonnet = getModelPricing('claude-3-5-sonnet');
    expect(claudeSonnet.provider).toBe('anthropic');
  });

  it('calculates the correct cost for standard tokens', () => {
    // gpt-4o: $2.50 per 1M input, $10.00 per 1M output
    const cost = calculateCost('gpt-4o', 1000000, 2000000);
    expect(cost.inputCost).toBeCloseTo(2.50);
    expect(cost.outputCost).toBeCloseTo(20.00);
    expect(cost.totalCost).toBeCloseTo(22.50);
  });

  it('safely falls back to frontier pricing default when model is unknown', () => {
    const unknownCost = calculateCost('unknown-alien-model', 1000000, 1000000);
    // Default fallback in pricing logic is 5.00 / 15.00
    expect(unknownCost.inputCost).toBeCloseTo(5.00);
    expect(unknownCost.outputCost).toBeCloseTo(15.00);
  });

  it('correctly calculates free cost for local ollama models', () => {
    const localCost = calculateCost('llama3.2', 1500000, 2000000);
    expect(localCost.totalCost).toBe(0);
    expect(localCost.inputCost).toBe(0);
  });
});
