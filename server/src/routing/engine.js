/**
 * NexusBroker — Intelligent Routing Engine
 * Implements multiple routing strategies:
 * 1. Direct — Use the requested model as-is
 * 2. Cost-Aware — Route to cheapest model in the same capability tier
 * 3. Cascading — Try cheap first, escalate on failure
 * 4. Semantic — Route by intent classification
 * 5. Load-Balanced — Round-robin or least-latency across providers
 */
import { getModelPricing, getAllPricing, TIER_ORDER, getCheapestModel } from '../config/pricing.js';
import { countMessagesTokens } from '../core/tokenCounter.js';
import { getProviderStatuses, isProviderConfigured } from '../providers/registry.js';

/**
 * Intent categories with associated optimal model tiers
 */
const INTENT_PATTERNS = {
  simple_qa: {
    patterns: [/^(what|who|when|where|how many|how much|is|are|was|were|did|does|do)\s/i, /\?\s*$/],
    maxTokens: 500,
    tier: 'economy',
    description: 'Simple factual questions'
  },
  classification: {
    patterns: [/classify|categorize|label|tag|sentiment|detect|identify type/i],
    maxTokens: 200,
    tier: 'budget',
    description: 'Classification and labeling tasks'
  },
  summarization: {
    patterns: [/summarize|summary|tldr|brief|condense|shorten|overview of/i],
    maxTokens: 1000,
    tier: 'economy',
    description: 'Text summarization'
  },
  code_generation: {
    patterns: [/write.*code|implement|function.*that|create.*class|debug|fix.*bug|refactor/i, /```/],
    maxTokens: 4000,
    tier: 'premium',
    description: 'Code generation and debugging'
  },
  creative_writing: {
    patterns: [/write.*story|poem|essay|creative|compose|draft.*email|letter/i],
    maxTokens: 2000,
    tier: 'premium',
    description: 'Creative content generation'
  },
  reasoning: {
    patterns: [/explain.*why|analyze|compare|evaluate|think.*step|reason.*through|prove|derive/i],
    maxTokens: 4000,
    tier: 'frontier',
    description: 'Complex reasoning and analysis'
  },
  translation: {
    patterns: [/translate|convert.*to.*language|in (spanish|french|german|chinese|japanese|arabic)/i],
    maxTokens: 2000,
    tier: 'economy',
    description: 'Language translation'
  },
  data_extraction: {
    patterns: [/extract|parse|json|structured|table|csv|fields|entities/i],
    maxTokens: 2000,
    tier: 'economy',
    description: 'Structured data extraction'
  },
  conversation: {
    patterns: [/chat|hello|hi|hey|thanks|okay|yes|no|sure/i],
    maxTokens: 500,
    tier: 'budget',
    description: 'Casual conversation'
  },
};

/**
 * Classify the intent of a prompt
 */
export function classifyIntent(messages) {
  if (!messages || messages.length === 0) return { intent: 'unknown', tier: 'premium' };

  // Get the last user message
  const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
  if (!lastUserMsg) return { intent: 'unknown', tier: 'premium' };

  const content = typeof lastUserMsg.content === 'string' ? lastUserMsg.content : JSON.stringify(lastUserMsg.content);

  // Check each intent pattern
  const scores = [];
  for (const [intent, config] of Object.entries(INTENT_PATTERNS)) {
    let score = 0;
    for (const pattern of config.patterns) {
      if (pattern.test(content)) score++;
    }
    if (score > 0) {
      scores.push({ intent, score, tier: config.tier, description: config.description });
    }
  }

  // Sort by score descending
  scores.sort((a, b) => b.score - a.score);

  if (scores.length > 0) {
    return scores[0];
  }

  // Heuristic fallback: use prompt length as complexity indicator
  const tokenCount = countMessagesTokens(messages);
  if (tokenCount < 100) return { intent: 'simple_qa', tier: 'economy' };
  if (tokenCount < 500) return { intent: 'general', tier: 'economy' };
  if (tokenCount < 2000) return { intent: 'complex', tier: 'premium' };
  return { intent: 'heavy', tier: 'frontier' };
}

/**
 * Get the best model for a given tier, considering provider health
 */
export function getBestModelForTier(tier, excludeProviders = []) {
  const allModels = getAllPricing();
  const statuses = getProviderStatuses();

  // Find models in the requested tier that are healthy and configured
  let candidates = allModels
    .filter(m => m.tier === tier)
    .filter(m => !excludeProviders.includes(m.provider))
    .filter(m => isProviderConfigured(m.provider))
    .filter(m => statuses[m.provider]?.healthy !== false);

  if (candidates.length === 0) {
    // Fall back to next tier up
    const tierIdx = TIER_ORDER.indexOf(tier);
    for (let i = tierIdx + 1; i < TIER_ORDER.length; i++) {
      candidates = allModels
        .filter(m => m.tier === TIER_ORDER[i])
        .filter(m => !excludeProviders.includes(m.provider))
        .filter(m => isProviderConfigured(m.provider))
        .filter(m => statuses[m.provider]?.healthy !== false);
      if (candidates.length > 0) break;
    }
  }

  if (candidates.length === 0) return null;

  // Sort by blended cost (input + output)
  candidates.sort((a, b) => (a.inputPer1M + a.outputPer1M) - (b.inputPer1M + b.outputPer1M));
  return candidates[0];
}

/**
 * Route a request using the specified strategy
 */
export function routeRequest(brokerRequest, strategy = 'direct') {
  const originalModel = brokerRequest.model;
  const routingDecision = {
    originalModel,
    selectedModel: originalModel,
    strategy,
    intent: null,
    reasoning: '',
    costSavingsEstimate: 0,
  };

  switch (strategy) {
    case 'direct':
      routingDecision.reasoning = 'Direct routing — using requested model as-is';
      break;

    case 'cost-aware': {
      const intent = classifyIntent(brokerRequest.messages);
      routingDecision.intent = intent;
      const bestModel = getBestModelForTier(intent.tier);
      if (bestModel) {
        routingDecision.selectedModel = bestModel.modelId;
        routingDecision.reasoning = `Cost-aware routing: classified as "${intent.intent}" (${intent.description}), routed to ${intent.tier} tier model`;

        // Calculate savings estimate
        const originalPricing = getModelPricing(originalModel);
        const selectedPricing = getModelPricing(bestModel.modelId);
        if (originalPricing.inputPer1M > 0) {
          routingDecision.costSavingsEstimate =
            1 - ((selectedPricing.inputPer1M + selectedPricing.outputPer1M) / (originalPricing.inputPer1M + originalPricing.outputPer1M));
        }
      } else {
        routingDecision.reasoning = 'Cost-aware routing: no suitable model found, falling back to direct';
      }
      break;
    }

    case 'cascading': {
      // For cascading, we return the cheapest model first; the broker engine
      // will handle re-routing on validation failure
      const cheapest = getCheapestModel();
      if (cheapest) {
        routingDecision.selectedModel = cheapest.modelId;
        routingDecision.reasoning = `Cascading routing: starting with cheapest model "${cheapest.modelId}", will escalate on failure`;
        routingDecision._cascadeTiers = [...TIER_ORDER];
        routingDecision._currentTierIdx = 0;
      }
      break;
    }

    case 'semantic': {
      const intent = classifyIntent(brokerRequest.messages);
      routingDecision.intent = intent;
      const bestModel = getBestModelForTier(intent.tier);
      if (bestModel) {
        routingDecision.selectedModel = bestModel.modelId;
        routingDecision.reasoning = `Semantic routing: "${intent.intent}" → ${intent.tier} tier → ${bestModel.modelId}`;
      }
      break;
    }

    case 'load-balanced': {
      // Round-robin across healthy providers
      const allModels = getAllPricing();
      const statuses = getProviderStatuses();
      const healthyModels = allModels
        .filter(m => isProviderConfigured(m.provider) && statuses[m.provider]?.healthy !== false);

      if (healthyModels.length > 0) {
        // Pick based on timestamp modulo for simple round-robin
        const idx = Date.now() % healthyModels.length;
        const selected = healthyModels[idx];
        routingDecision.selectedModel = selected.modelId;
        routingDecision.reasoning = `Load-balanced routing: selected ${selected.modelId} from ${healthyModels.length} healthy models`;
      }
      break;
    }

    default:
      routingDecision.reasoning = `Unknown strategy "${strategy}", falling back to direct`;
  }

  return routingDecision;
}

/**
 * Get the next cascading tier model
 */
export function getNextCascadeModel(currentModel, excludeProviders = []) {
  const currentPricing = getModelPricing(currentModel);
  const currentTierIdx = TIER_ORDER.indexOf(currentPricing.tier);

  for (let i = currentTierIdx + 1; i < TIER_ORDER.length; i++) {
    const model = getBestModelForTier(TIER_ORDER[i], excludeProviders);
    if (model) return model;
  }

  return null; // No higher tier available
}

export default {
  classifyIntent,
  getBestModelForTier,
  routeRequest,
  getNextCascadeModel,
  INTENT_PATTERNS,
};
