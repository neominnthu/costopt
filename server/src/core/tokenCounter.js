/**
 * NexusBroker — Token Counter Engine
 * Accurate token counting using gpt-tokenizer for OpenAI-compatible models,
 * with estimation fallbacks for other providers.
 */
import { encode } from 'gpt-tokenizer';

/**
 * Count tokens in a string using the cl100k_base tokenizer (GPT-4/3.5 class)
 */
export function countTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  try {
    return encode(text).length;
  } catch {
    // Fallback: ~4 characters per token is the industry average
    return Math.ceil(text.length / 4);
  }
}

/**
 * Count tokens in a chat messages array (OpenAI format)
 * Each message has ~4 tokens of overhead for role/formatting
 */
export function countMessagesTokens(messages) {
  if (!Array.isArray(messages)) return 0;
  let total = 0;
  for (const msg of messages) {
    total += 4; // overhead per message (role, separators)
    if (msg.content) {
      if (typeof msg.content === 'string') {
        total += countTokens(msg.content);
      } else if (Array.isArray(msg.content)) {
        // Multi-modal content array
        for (const part of msg.content) {
          if (part.type === 'text') {
            total += countTokens(part.text);
          } else if (part.type === 'image_url') {
            total += 85; // base image token cost
          }
        }
      }
    }
    if (msg.name) total += countTokens(msg.name);
    if (msg.tool_calls) {
      total += countTokens(JSON.stringify(msg.tool_calls));
    }
  }
  total += 2; // priming tokens
  return total;
}

/**
 * Estimate output tokens from a streaming response
 * (called after completion)
 */
export function countResponseTokens(responseText) {
  return countTokens(responseText);
}

/**
 * Get a rough token estimate from character count (fast fallback)
 */
export function estimateTokens(charCount) {
  return Math.ceil(charCount / 3.8);
}

/**
 * Generate a hash for cache key purposes
 */
export function hashPrompt(messages, model) {
  const content = JSON.stringify({ messages, model });
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

export default { countTokens, countMessagesTokens, countResponseTokens, estimateTokens, hashPrompt };
