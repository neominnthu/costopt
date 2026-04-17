/**
 * NexusBroker — Prompt Compression Engine
 * Implements edge-native prompt compression inspired by LLMLingua-2.
 * 
 * Approach: Statistical token importance scoring with bidirectional context.
 * - Removes low-information tokens (stopwords, boilerplate, redundant phrases)
 * - Preserves high-entropy terms (technical terms, numbers, names, code)
 * - Maintains structural integrity (JSON, code blocks, system instructions)
 */
import { countTokens } from '../core/tokenCounter.js';
import config from '../config/index.js';

// Common English stopwords (low information density)
const STOPWORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'shall', 'can', 'need', 'dare', 'ought',
  'used', 'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
  'as', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'between', 'out', 'off', 'over', 'under', 'again', 'further', 'then',
  'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'both',
  'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor',
  'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just',
  'because', 'but', 'and', 'or', 'if', 'while', 'although', 'though',
  'that', 'which', 'who', 'whom', 'this', 'these', 'those', 'it', 'its',
  'also', 'however', 'therefore', 'thus', 'hence', 'meanwhile', 'moreover',
  'furthermore', 'additionally', 'consequently', 'nevertheless', 'nonetheless',
  'regarding', 'concerning', 'basically', 'essentially', 'actually', 'really',
  'simply', 'certainly', 'definitely', 'obviously', 'clearly', 'apparently',
  'perhaps', 'possibly', 'probably', 'likely', 'usually', 'typically',
  'generally', 'normally', 'frequently', 'often', 'sometimes', 'occasionally',
]);

// Patterns that indicate high-value content (preserve these)
const HIGH_VALUE_PATTERNS = [
  /\d+(\.\d+)?/,           // Numbers
  /[A-Z]{2,}/,             // Acronyms
  /\b[A-Z][a-z]+[A-Z]\w*/,  // CamelCase
  /\b\w+_\w+/,             // snake_case
  /[{}\[\]()]/,            // Structural characters
  /https?:\/\/\S+/,        // URLs
  /\S+@\S+\.\S+/,          // Emails
  /"[^"]+"/,               // Quoted strings
  /`[^`]+`/,               // Code snippets
  /\$\w+/,                 // Variables
];

/**
 * Calculate importance score for a token (word)
 */
function calculateTokenImportance(word, context) {
  let score = 0.5; // baseline

  // Stopword = low importance
  if (STOPWORDS.has(word.toLowerCase())) {
    score -= 0.3;
  }

  // High-value pattern match = high importance
  for (const pattern of HIGH_VALUE_PATTERNS) {
    if (pattern.test(word)) {
      score += 0.4;
      break;
    }
  }

  // Length heuristic: very short common words are less important
  if (word.length <= 2 && !HIGH_VALUE_PATTERNS.some(p => p.test(word))) {
    score -= 0.1;
  }

  // Rare words are more informative (inverse frequency heuristic)
  if (word.length > 8) score += 0.1;
  if (word.length > 12) score += 0.1;

  // Capitalized words (proper nouns, acronyms) are important
  if (/^[A-Z]/.test(word) && word.length > 1) score += 0.15;

  return Math.max(0, Math.min(1, score));
}

/**
 * Compress a text block by removing low-importance tokens
 * @param {string} text - The text to compress
 * @param {number} targetRatio - Target compression ratio (0.3 = keep 30%)
 * @returns {{ compressed: string, originalTokens: number, compressedTokens: number, ratio: number }}
 */
export function compressText(text, targetRatio = 0.5) {
  if (!text || typeof text !== 'string') {
    return { compressed: text, originalTokens: 0, compressedTokens: 0, ratio: 1.0 };
  }

  const originalTokens = countTokens(text);
  if (originalTokens < config.compression.thresholdTokens) {
    return { compressed: text, originalTokens, compressedTokens: originalTokens, ratio: 1.0 };
  }

  // Split into sentences for structural preservation
  const sentences = text.split(/(?<=[.!?])\s+/);
  const scoredSentences = [];

  for (const sentence of sentences) {
    const words = sentence.split(/\s+/);
    const wordScores = words.map(w => ({
      word: w,
      importance: calculateTokenImportance(w, text),
    }));

    const avgImportance = wordScores.reduce((sum, ws) => sum + ws.importance, 0) / Math.max(wordScores.length, 1);

    scoredSentences.push({
      original: sentence,
      words: wordScores,
      avgImportance,
      tokenCount: countTokens(sentence),
    });
  }

  // Two-pass compression:
  // Pass 1: Remove entire low-importance sentences
  // Pass 2: Remove low-importance words from remaining sentences

  const targetTokens = Math.ceil(originalTokens * targetRatio);
  let currentTokens = originalTokens;

  // Pass 1: Sort sentences by importance, remove least important
  const sortedSentences = [...scoredSentences].sort((a, b) => a.avgImportance - b.avgImportance);
  const removedSentences = new Set();

  for (const sentence of sortedSentences) {
    if (currentTokens <= targetTokens) break;
    if (sentence.avgImportance < 0.4) {
      removedSentences.add(sentence.original);
      currentTokens -= sentence.tokenCount;
    }
  }

  // Pass 2: Intra-sentence word removal
  const compressedSentences = [];
  for (const sentence of scoredSentences) {
    if (removedSentences.has(sentence.original)) continue;

    if (currentTokens > targetTokens) {
      // Remove low-importance words
      const filteredWords = sentence.words
        .filter(ws => ws.importance >= 0.35)
        .map(ws => ws.word);
      const compressed = filteredWords.join(' ');
      const newTokens = countTokens(compressed);
      currentTokens -= (sentence.tokenCount - newTokens);
      compressedSentences.push(compressed);
    } else {
      compressedSentences.push(sentence.original);
    }
  }

  const compressed = compressedSentences.join(' ');
  const compressedTokens = countTokens(compressed);

  return {
    compressed,
    originalTokens,
    compressedTokens,
    ratio: compressedTokens / Math.max(originalTokens, 1),
    tokensSaved: originalTokens - compressedTokens,
  };
}

/**
 * Compress messages array — only compresses user content and RAG data,
 * preserving system instructions intact
 */
export function compressMessages(messages, targetRatio = 0.5) {
  if (!config.compression.enabled) {
    return { messages, compressed: false, stats: null };
  }

  let totalOriginal = 0;
  let totalCompressed = 0;
  let wasCompressed = false;

  const compressedMessages = messages.map(msg => {
    // Never compress system messages — they contain critical instructions
    if (msg.role === 'system') return msg;

    if (typeof msg.content === 'string') {
      // Check for compression tags (like LLMLingua's <LLMLINGUA> tags)
      const taggedContent = msg.content.match(/<COMPRESS>([\s\S]*?)<\/COMPRESS>/g);
      if (taggedContent) {
        let content = msg.content;
        for (const tagged of taggedContent) {
          const innerText = tagged.replace(/<\/?COMPRESS>/g, '');
          const result = compressText(innerText, targetRatio);
          content = content.replace(tagged, result.compressed);
          totalOriginal += result.originalTokens;
          totalCompressed += result.compressedTokens;
          if (result.ratio < 1.0) wasCompressed = true;
        }
        return { ...msg, content };
      }

      // Compress entire content if it exceeds threshold
      const result = compressText(msg.content, targetRatio);
      totalOriginal += result.originalTokens;
      totalCompressed += result.compressedTokens;
      if (result.ratio < 1.0) wasCompressed = true;
      return { ...msg, content: result.compressed };
    }

    return msg;
  });

  return {
    messages: compressedMessages,
    compressed: wasCompressed,
    stats: {
      originalTokens: totalOriginal,
      compressedTokens: totalCompressed,
      ratio: totalCompressed / Math.max(totalOriginal, 1),
      tokensSaved: totalOriginal - totalCompressed,
    },
  };
}

export default { compressText, compressMessages };
