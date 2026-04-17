import { describe, it, expect } from 'vitest';
import { classifyIntent, routeRequest } from '../src/routing/engine.js';

describe('Intelligent Routing Engine', () => {
  const dummyRequest = {
    messages: [{ role: 'user', content: 'What is the capital of Japan? Keep it brief.' }]
  };

  it('classifies intents correctly', () => {
    const qaIntent = classifyIntent([{ role: 'user', content: 'what is a quantum computer' }]);
    expect(['simple_qa', 'conversation', 'reasoning']).toContain(qaIntent.intent);

    const codeIntent = classifyIntent([{ role: 'user', content: 'please write code to scrape a website' }]);
    expect(codeIntent.intent).toBe('code_generation');
  });

  it('handles direct routing strategy properly', () => {
    const decision = routeRequest({ model: 'gpt-4o', ...dummyRequest }, 'direct');
    expect(decision.selectedModel).toBe('gpt-4o');
    expect(decision.strategy).toBe('direct');
  });

  it('downgrades models aggressively when cost-aware strategy is active for simple tasks', () => {
    // Asking "what is" should trigger semantic routing to a cheaper model than gpt-4o
    const req = { model: 'gpt-4o', messages: [{ role: 'user', content: 'Hello!' }] };
    const decision = routeRequest(req, 'cost-aware');
    
    // It should downgrade to gemini-2.0-flash-lite or similar budget model
    expect(decision.selectedModel).not.toBe('gpt-4o');
    expect(decision.costSavingsEstimate).toBeGreaterThan(0);
  });

  it('routes to specific targets when semantic routing is explicitly requested', () => {
    const devReq = { model: 'any', messages: [{ role: 'user', content: 'implement a binary search tree in C++' }] };
    const decision = routeRequest(devReq, 'semantic');
    // Code generation maps to premium tier
    const premiumModels = ['gpt-4o', 'claude-3-5-sonnet', 'gemini-1.5-pro', 'o3-mini'];
    expect(premiumModels).toContain(decision.selectedModel);
  });
});
