/**
 * NexusBroker — Semantic Embedding Engine
 * Provides local vector generation using ONNX / Transformers.js
 */
import { pipeline } from '@xenova/transformers';

let embedder = null;
let initializing = false;

/**
 * Initialize the embedding pipeline
 */
export async function initEmbedder() {
  if (embedder) return embedder;
  if (initializing) return null;

  initializing = true;
  console.log('[Embeddings] Initializing Semantic Engine (all-MiniLM-L6-v2)...');
  
  try {
    embedder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    console.log('✓ Semantic Embedding Engine ready');
    return embedder;
  } catch (err) {
    console.error('[Embeddings] Failed to init embedder:', err.message);
    throw err;
  } finally {
    initializing = false;
  }
}

/**
 * Generate a vector for a given text
 */
export async function generateEmbedding(text) {
  const pipe = await initEmbedder();
  if (!pipe) throw new Error('Embedder not ready');

  // Generate embedding (mean pooling requested)
  const output = await pipe(text, { pooling: 'mean', normalize: true });
  return Array.from(output.data);
}

/**
 * Calculate cosine similarity between two vectors
 */
export function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

export default {
  initEmbedder,
  generateEmbedding,
  cosineSimilarity
};
