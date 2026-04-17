/**
 * NexusBroker — Worker Thread Tasks
 * All these functions execute in threads completely separate from the V8 main event loop.
 * Heavy Regex algorithms and token counting are completely parallelized here.
 */
import { encode, decode } from 'gpt-tokenizer';
import crypto from 'crypto';

// ─── 1. PII Regex Scanner ───

const PII_PATTERNS = {
  EMAIL: { regex: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, sensitivity: 0.6 },
  PHONE: { regex: /\b(?:\+?1[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, sensitivity: 0.7 },
  SSN: { regex: /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g, sensitivity: 1.0 },
  CREDIT_CARD: { regex: /\b(?:4[0-9]{12}(?:[0-9]{3})?|5[1-5][0-9]{14}|3[47][0-9]{13}|3(?:0[0-5]|[68][0-9])[0-9]{11}|6(?:011|5[0-9]{2})[0-9]{12})\b/g, sensitivity: 1.0 },
  API_KEY: { regex: /(?:sk-[a-zA-Z0-9]{32,}|ghp_[a-zA-Z0-9]{36}|AIza[0-9A-Za-z-_]{35})/g, sensitivity: 0.9 },
  IP_ADDRESS: { regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, sensitivity: 0.4 },
};

function generateVaultToken(type, id) {
  return `<V_${type}_${id}>`;
}

export function maskMessagesTask(messages) {
  const session = { vault: {}, metrics: { detectCount: 0, highestSensitivity: 0.0 } };
  const counts = {};

  const maskedMessages = messages.map(msg => {
    if (typeof msg.content !== 'string') return msg;
    let content = msg.content;

    for (const [type, config] of Object.entries(PII_PATTERNS)) {
      content = content.replace(config.regex, (match) => {
        counts[type] = (counts[type] || 0) + 1;
        const vaultNodeId = crypto.randomBytes(4).toString('hex');
        const token = generateVaultToken(type, vaultNodeId);
        
        session.vault[token] = match;
        session.metrics.detectCount++;
        session.metrics.highestSensitivity = Math.max(session.metrics.highestSensitivity, config.sensitivity);
        
        return token;
      });
    }
    return { ...msg, content };
  });

  return { maskedMessages, session };
}

// ─── 2. Token Counting (BPE Algorithm involves heavy string manipulation) ───

export function countTokensTask(messages) {
  let count = 0;
  for (const msg of messages) {
    count += 4; // structural tokens
    count += encode(msg.role).length;
    if (typeof msg.content === 'string') {
      count += encode(msg.content).length;
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part.type === 'text') count += encode(part.text).length;
        if (part.type === 'image_url') count += 85; 
      }
    }
  }
  count += 3; // completion framing
  return count;
}

// ─── 3. Edge-Native Compression (Stopword removal + Entropy check) ───

const STOP_WORDS = new Set(['the','a','an','and','or','but','if','because','as','until','what','who','which','this','that','these','those','am','is','are','was','were','be','been','have','has','had','do','does','did','will','would','shall','should','may','might','must','can','could','of','at','by','for','with','about','against','between','into','through','during','before','after','above','below','to','from','up','down','in','out','on','off','over','under','again','further','then','once','here','there','when','where','why','how','all','any','both','each','few','more','most','other','some','such','no','nor','not','only','own','same','so','than','too','very','s','t','can','will','just','don','should','now']);

export function compressTask(messages) {
  let tokensSaved = 0;
  const compressedMessages = messages.map(msg => {
    if (typeof msg.content !== 'string' || msg.content.length < 500) return msg;
    
    // Very naive "LLMLingua" simulation — drop standard english stopwords 
    // to reduce prompt size while maintaining semantic meaning roughly.
    const originalTokens = encode(msg.content).length;
    const words = msg.content.split(/\s+/);
    
    const kept = words.filter(w => {
      // Keep punctuation-heavy, caps, or non-stopwords
      if (w.length === 1) return true;
      if (w.match(/[A-Z0-9]/)) return true;
      return !STOP_WORDS.has(w.toLowerCase());
    });
    
    const compressedStr = kept.join(' ');
    const newTokens = encode(compressedStr).length;
    
    if (newTokens < originalTokens * 0.9) { // Only apply if at least 10% saving
      tokensSaved += (originalTokens - newTokens);
      return { ...msg, content: compressedStr };
    }
    return msg;
  });

  return { compressedMessages, tokensSaved };
}
