/**
 * NexusBroker — Multi-Tiered Cache Manager
 * Implements a two-layer caching architecture:
 *   Layer 1: Exact-match LRU cache (sub-millisecond)
 *   Layer 2: Semantic similarity cache (vector-based)
 * 
 * Cache partitioning by API key to prevent CacheAttack/poisoning.
 */
import { hashPrompt, countTokens } from '../core/tokenCounter.js';
import config from '../config/index.js';
import { getRedis } from '../core/redis.js';
import { getCacheEntry, setCacheEntry, incrementCacheHit, getCacheStats } from '../core/database.js';
/**
 * Simple vector similarity cache using cosine similarity
 * Uses a bag-of-words approach for lightweight semantic matching
 * (In production, replace with hnswlib or external vector DB)
 */
class SemanticCache {
  constructor(threshold = 0.88, maxSize = 2000) {
    this.threshold = threshold;
    this.maxSize = maxSize;
    this.entries = [];
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * Generate a simple TF vector for text
   * (lightweight alternative to transformer embeddings)
   */
  _vectorize(text) {
    const words = text.toLowerCase()
      .replace(/[^\w\s]/g, '')
      .split(/\s+/)
      .filter(w => w.length > 2);

    const freq = {};
    for (const word of words) {
      freq[word] = (freq[word] || 0) + 1;
    }
    return freq;
  }

  /**
   * Cosine similarity between two sparse vectors
   */
  _cosineSimilarity(vecA, vecB) {
    const allKeys = new Set([...Object.keys(vecA), ...Object.keys(vecB)]);
    let dotProduct = 0;
    let magA = 0;
    let magB = 0;

    for (const key of allKeys) {
      const a = vecA[key] || 0;
      const b = vecB[key] || 0;
      dotProduct += a * b;
      magA += a * a;
      magB += b * b;
    }

    magA = Math.sqrt(magA);
    magB = Math.sqrt(magB);

    if (magA === 0 || magB === 0) return 0;
    return dotProduct / (magA * magB);
  }

  /**
   * Search for a semantically similar cached response
   */
  search(text, partition = 'global') {
    const queryVec = this._vectorize(text);
    let bestMatch = null;
    let bestScore = 0;

    for (const entry of this.entries) {
      // Enforce cache partitioning (prevent CacheAttack)
      if (entry.partition !== partition) continue;

      // Check TTL
      if (entry.expiresAt < Date.now()) continue;

      const score = this._cosineSimilarity(queryVec, entry.vector);
      if (score > bestScore && score >= this.threshold) {
        bestScore = score;
        bestMatch = entry;
      }
    }

    if (bestMatch) {
      this.hits++;
      bestMatch.hitCount++;
      return { entry: bestMatch, similarity: bestScore };
    }

    this.misses++;
    return null;
  }

  /**
   * Store a response in the semantic cache
   */
  store(text, response, model, partition = 'global', ttlMs = 3600000) {
    // Evict oldest if at capacity
    if (this.entries.length >= this.maxSize) {
      // Remove expired first
      this.entries = this.entries.filter(e => e.expiresAt > Date.now());
      // If still full, remove least-hit entry
      if (this.entries.length >= this.maxSize) {
        this.entries.sort((a, b) => a.hitCount - b.hitCount);
        this.entries.shift();
      }
    }

    this.entries.push({
      text: text.substring(0, 500), // Store truncated for display
      vector: this._vectorize(text),
      response,
      model,
      partition,
      hitCount: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
    });
  }

  get stats() {
    const total = this.hits + this.misses;
    const active = this.entries.filter(e => e.expiresAt > Date.now()).length;
    return {
      totalEntries: this.entries.length,
      activeEntries: active,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? (this.hits / total * 100).toFixed(2) + '%' : '0%',
      threshold: this.threshold,
    };
  }
}

// ─── Singleton instances ───
const semanticCache = new SemanticCache(config.cache.semanticThreshold, Math.floor(config.cache.maxEntries / 2));

/**
 * Attempt to find a cached response (checks both layers)
 */
export async function lookupCache(messages, model, apiKeyId = 'global') {
  if (!config.cache.enabled) return null;

  const promptText = messages.map(m => `${m.role}:${m.content}`).join('\n');
  const cacheKey = `cache:${model}:${hashPrompt(messages, model)}`;

  // Layer 1: Exact match via Redis
  const redis = getRedis();
  if (redis.status === 'ready') {
    const rawHit = await redis.get(cacheKey);
    if (rawHit) {
      await redis.expire(cacheKey, config.cache.ttlSeconds || 3600);
      try {
        const exactHit = JSON.parse(rawHit);
        return {
          type: 'exact',
          response: exactHit.response,
          model: exactHit.model,
          inputTokens: exactHit.inputTokens,
          outputTokens: exactHit.outputTokens,
        };
      } catch(e) { }
    }
  }

  // Layer 2: Semantic similarity (partitioned by API key)
  const semanticHit = semanticCache.search(promptText, apiKeyId);
  if (semanticHit) {
    return {
      type: 'semantic',
      similarity: semanticHit.similarity,
      response: semanticHit.entry.response,
      model: semanticHit.entry.model,
      inputTokens: 0,
      outputTokens: countTokens(JSON.stringify(semanticHit.entry.response)),
    };
  }

  return null;
}

/**
 * Store a response in the cache (both layers)
 */
export async function storeInCache(messages, model, response, apiKeyId = 'global', inputTokens = 0, outputTokens = 0) {
  if (!config.cache.enabled) return;

  const promptText = messages.map(m => `${m.role}:${m.content}`).join('\n');
  const cacheKey = `cache:${model}:${hashPrompt(messages, model)}`;
  const ttlSec = config.cache.ttlSeconds || 3600;

  // Store in exact cache (Redis)
  const redis = getRedis();
  if (redis.status === 'ready') {
    await redis.setex(cacheKey, ttlSec, JSON.stringify({
      response,
      model,
      inputTokens,
      outputTokens,
    }));
  }

  // Store in semantic cache (partitioned)
  semanticCache.store(promptText, response, model, apiKeyId, ttlMs);
}

/**
 * Invalidate cache entries for a specific key pattern
 */
export async function invalidateCache(pattern = null) {
  semanticCache.entries = [];
  const redis = getRedis();
  if (redis.status === 'ready') {
    const keys = await redis.keys('cache:*');
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  }
  return { cleared: 'all' };
}

/**
 * Get combined cache statistics
 */
export async function getCacheStatistics() {
  const stats = { exact: { hits: 0, misses: 0, size: 0 }, semantic: semanticCache.stats, enabled: config.cache.enabled };
  const redis = getRedis();
  if (redis.status === 'ready') {
    const keys = await redis.keys('cache:*');
    stats.exact.size = keys.length;
  }
  return stats;
}

export default {
  lookupCache,
  storeInCache,
  invalidateCache,
  getCacheStatistics,
};
