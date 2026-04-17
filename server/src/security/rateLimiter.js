/**
 * NexusBroker — Distributed Token-Bucket Rate Limiter & Budget Enforcer
 * Implements atomic token-based rate limiting via Redis Lua scripts
 */
import { getBudgetStatus } from '../core/database.js';
import { getRedis } from '../core/redis.js';
import config from '../config/index.js';

// Lua script for atomic token bucket deduction
const TOKEN_BUCKET_SCRIPT = `
  local bucket_key = KEYS[1]
  local capacity = tonumber(ARGV[1])
  local refill_rate = tonumber(ARGV[2]) -- tokens per second
  local requested = tonumber(ARGV[3])
  local now = tonumber(ARGV[4]) -- seconds

  local bucket = redis.call('HMGET', bucket_key, 'tokens', 'last_refill')
  local tokens = tonumber(bucket[1])
  local last_refill = tonumber(bucket[2])

  if not tokens then
    tokens = capacity
    last_refill = now
  else
    local elapsed = now - last_refill
    tokens = math.min(capacity, tokens + (elapsed * refill_rate))
  end

  if tokens >= requested then
    tokens = tokens - requested
    redis.call('HMSET', bucket_key, 'tokens', tokens, 'last_refill', now)
    redis.call('EXPIRE', bucket_key, 86400) -- expire after a day of inactivity
    return {1, tokens} 
  else
    redis.call('HMSET', bucket_key, 'tokens', tokens, 'last_refill', now)
    local wait_sec = (requested - tokens) / refill_rate
    return {0, tokens, math.ceil(wait_sec * 1000)}
  end
`;

export async function checkRateLimit(apiKeyId, estimatedTokens, keyConfig, orgId = 'org_default') {
  keyConfig = keyConfig || {};
  const redis = getRedis();
  
  // Try Redis first, fallback to allow if Redis is down (fail-open for network partitions)
  if (redis.status !== 'ready') return { allowed: true, remaining: 999999 };

  const now = Math.floor(Date.now() / 1000);
  
  // 1. Global limit
  const globalRate = config.rateLimit.globalTokensPerMinute / 60;
  try {
    const globalRes = await redis.eval(
      TOKEN_BUCKET_SCRIPT, 1, 
      'rl:global', 
      config.rateLimit.globalTokensPerMinute, 
      globalRate, 
      estimatedTokens, 
      now
    );
    if (globalRes[0] === 0) {
      return { allowed: false, reason: 'Global token rate limit exceeded', retryAfterMs: globalRes[2], type: 'rate_limit' };
    }

    // 2. Per-key limit
    const keyTokensPerMin = keyConfig.max_tokens_per_minute || config.rateLimit.defaultKeyTokensPerMinute;
    const keyRes = await redis.eval(
      TOKEN_BUCKET_SCRIPT, 1,
      `rl:key:${apiKeyId}`,
      keyTokensPerMin,
      keyTokensPerMin / 60,
      estimatedTokens,
      now
    );

    if (keyRes[0] === 0) {
      // Refund globals (naive refund by incrbyfloat, for prod use a proper refund script)
      redis.hincrbyfloat('rl:global', 'tokens', estimatedTokens); 
      return { allowed: false, reason: 'API key token rate limit exceeded', retryAfterMs: keyRes[2], remaining: keyRes[1], type: 'rate_limit' };
    }

    return { allowed: true, remaining: keyRes[1] };
  } catch (err) {
    console.error('Redis Rate Limit Error:', err.message);
    return { allowed: true, remaining: 999999 }; // Fail-open
  }
}

export async function checkBudget(apiKeyId, estimatedCostUsd, keyConfig, orgId = 'org_default') {
  keyConfig = keyConfig || {};
  // Still using sqlite for budget, but wrapped async
  const budget = getBudgetStatus(apiKeyId, orgId);
  const dailyLimit = keyConfig.max_daily_budget_usd !== undefined ? keyConfig.max_daily_budget_usd : config.rateLimit.defaultKeyDailyBudgetUsd;
  const monthlyLimit = keyConfig.max_monthly_budget_usd !== undefined ? keyConfig.max_monthly_budget_usd : (dailyLimit * 30);

  if (budget.daily.cost + estimatedCostUsd > dailyLimit) return { allowed: false, reason: 'Daily budget exhausted', type: 'budget' };
  if (budget.monthly.cost + estimatedCostUsd > monthlyLimit) return { allowed: false, reason: 'Monthly budget exhausted', type: 'budget' };
  
  return { allowed: true };
}

export async function getAllBucketStatuses() {
  const redis = getRedis();
  if (redis.status !== 'ready') return { global: null, keys: {} };
  
  const global = await redis.hmget('rl:global', 'tokens', 'last_refill');
  return {
    global: { remaining: global[0] || 'Unknown', capacity: config.rateLimit.globalTokensPerMinute },
    keys: {}
  };
}

export async function resetBucket(apiKeyId) {
  const redis = getRedis();
  if (redis.status !== 'ready') return false;
  if (apiKeyId === 'global') {
    await redis.del('rl:global');
    return true;
  }
  await redis.del(`rl:key:${apiKeyId}`);
  return true;
}

export default { checkRateLimit, checkBudget, getAllBucketStatuses, resetBucket };
