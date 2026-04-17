/**
 * NexusBroker — PII Detection & Context-Preserving Masking Engine
 * 
 * Implements format-preserving tokenization that replaces sensitive data with
 * semantically meaningful placeholders, allowing LLMs to maintain contextual
 * understanding without exposure to raw PII.
 * 
 * Features:
 * - Regex + pattern-based PII detection
 * - Context-preserving tokenization (e.g., "John Smith" → <PERSON_1>)
 * - Reversible masking with secure vault storage
 * - Sensitivity scoring for dynamic routing decisions
 */

// ─── PII Detection Patterns ───

const PII_PATTERNS = {
  email: {
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    type: 'EMAIL',
    sensitivity: 0.7,
    description: 'Email address',
  },
  phone_us: {
    regex: /\b(\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g,
    type: 'PHONE',
    sensitivity: 0.6,
    description: 'US phone number',
  },
  phone_intl: {
    regex: /\b\+\d{1,3}[-.\s]?\d{1,4}[-.\s]?\d{3,4}[-.\s]?\d{3,4}\b/g,
    type: 'PHONE',
    sensitivity: 0.6,
    description: 'International phone number',
  },
  ssn: {
    regex: /\b\d{3}[-.\s]?\d{2}[-.\s]?\d{4}\b/g,
    type: 'SSN',
    sensitivity: 1.0,
    description: 'Social Security Number',
  },
  credit_card: {
    regex: /\b(?:\d{4}[-.\s]?){3}\d{4}\b/g,
    type: 'CREDIT_CARD',
    sensitivity: 1.0,
    description: 'Credit card number',
  },
  ip_address: {
    regex: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
    type: 'IP_ADDRESS',
    sensitivity: 0.4,
    description: 'IP address',
  },
  date_of_birth: {
    regex: /\b(?:0[1-9]|1[0-2])[\/\-](0[1-9]|[12]\d|3[01])[\/\-](?:19|20)\d{2}\b/g,
    type: 'DOB',
    sensitivity: 0.8,
    description: 'Date of birth',
  },
  us_address: {
    regex: /\b\d{1,5}\s+\w+\s+(?:Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Lane|Ln|Road|Rd|Court|Ct|Way|Place|Pl)\.?\s*(?:#?\s*\w+)?\b/gi,
    type: 'ADDRESS',
    sensitivity: 0.7,
    description: 'US street address',
  },
  passport: {
    regex: /\b[A-Z]{1,2}\d{6,9}\b/g,
    type: 'PASSPORT',
    sensitivity: 1.0,
    description: 'Passport number',
  },
  medical_record: {
    regex: /\b(?:MRN|Medical\s*Record)\s*#?\s*:?\s*\d{5,12}\b/gi,
    type: 'MEDICAL_ID',
    sensitivity: 1.0,
    description: 'Medical record number',
  },
  api_key: {
    regex: /\b(?:sk|pk|api|key|token|secret)[-_]?[A-Za-z0-9]{20,}\b/gi,
    type: 'API_KEY',
    sensitivity: 0.9,
    description: 'API key or secret',
  },
};

/**
 * PII Masking session — stores mappings for reversible tokenization
 */
class PIIMaskingSession {
  constructor() {
    this.vault = new Map(); // token → original value
    this.reverseVault = new Map(); // original value → token
    this.counters = {}; // type → count for sequential numbering
    this.detections = [];
  }

  /**
   * Generate a context-preserving token
   */
  _generateToken(type) {
    this.counters[type] = (this.counters[type] || 0) + 1;
    return `<${type}_${this.counters[type]}>`;
  }

  /**
   * Mask a detected PII value
   */
  mask(originalValue, type) {
    // Check if already masked
    if (this.reverseVault.has(originalValue)) {
      return this.reverseVault.get(originalValue);
    }

    const token = this._generateToken(type);
    this.vault.set(token, originalValue);
    this.reverseVault.set(originalValue, token);
    return token;
  }

  /**
   * Unmask all tokens in a response
   */
  unmask(text) {
    let unmasked = text;
    for (const [token, original] of this.vault) {
      unmasked = unmasked.replaceAll(token, original);
    }
    return unmasked;
  }

  /**
   * Get session statistics
   */
  get stats() {
    return {
      totalMasked: this.vault.size,
      byType: { ...this.counters },
      detections: this.detections.length,
    };
  }
}

/**
 * Detect PII in text and return findings
 */
export function detectPII(text) {
  if (!text || typeof text !== 'string') return [];

  const detections = [];
  for (const [name, pattern] of Object.entries(PII_PATTERNS)) {
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
    let match;
    while ((match = regex.exec(text)) !== null) {
      detections.push({
        type: pattern.type,
        value: match[0],
        index: match.index,
        length: match[0].length,
        sensitivity: pattern.sensitivity,
        description: pattern.description,
      });
    }
  }

  return detections;
}

/**
 * Calculate overall sensitivity score for a text
 * Returns 0-1 where 1 = extremely sensitive
 */
export function calculateSensitivityScore(detections) {
  if (detections.length === 0) return 0;
  const maxSensitivity = Math.max(...detections.map(d => d.sensitivity));
  const densityScore = Math.min(detections.length / 10, 1); // normalize by 10 detections
  return (maxSensitivity * 0.7) + (densityScore * 0.3);
}

/**
 * Mask PII in messages array
 * Returns masked messages + a session for later unmasking
 */
export function maskMessages(messages) {
  const session = new PIIMaskingSession();
  let totalDetections = 0;

  const maskedMessages = messages.map(msg => {
    if (typeof msg.content !== 'string') return msg;

    const detections = detectPII(msg.content);
    totalDetections += detections.length;
    session.detections.push(...detections);

    if (detections.length === 0) return msg;

    let maskedContent = msg.content;
    // Sort by index descending to avoid offset issues
    const sorted = [...detections].sort((a, b) => b.index - a.index);
    for (const det of sorted) {
      const token = session.mask(det.value, det.type);
      maskedContent = maskedContent.substring(0, det.index) + token + maskedContent.substring(det.index + det.length);
    }

    return { ...msg, content: maskedContent };
  });

  return {
    messages: maskedMessages,
    session,
    totalDetections,
    sensitivityScore: calculateSensitivityScore(session.detections),
  };
}

/**
 * Unmask PII in a response using the session vault
 */
export function unmaskResponse(responseText, session) {
  if (!session) return responseText;
  return session.unmask(responseText);
}

/**
 * Check if request should be rerouted due to high sensitivity
 */
export function shouldRerouteToLocal(sensitivityScore, threshold = 0.8) {
  return sensitivityScore >= threshold;
}

export default {
  detectPII,
  calculateSensitivityScore,
  maskMessages,
  unmaskResponse,
  shouldRerouteToLocal,
};
