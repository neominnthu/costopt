/**
 * NexusBroker — Admin API Routes
 * Management endpoints for API keys, configuration, and system controls.
 */
import {
  createApiKey, getAllApiKeys, revokeApiKey, updateApiKey,
  getUsageStats, getRecentRequests, getProviderHealth,
  getAllProviderConfigs, saveProviderConfig
} from '../core/database.js';
import { runHealthChecks, listAvailableProviders } from '../providers/registry.js';
import { getCacheStatistics, invalidateCache } from '../cache/manager.js';
import { getAllBucketStatuses, resetBucket } from '../security/rateLimiter.js';
import { getAllPricing } from '../config/pricing.js';
import config from '../config/index.js';

/**
 * Simple admin auth middleware
 */
async function requireAdmin(request, reply) {
  // 1. Try static API Key (for CLI/scripts)
  const authHeader = request.headers['authorization'];
  const xApiKey = request.headers['x-api-key'];
  const adminKey = config.admin.apiKey;
  const providedKey = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : xApiKey;

  if (providedKey === adminKey) return null;

  // 2. Try JWT Auth
  try {
    await request.jwtVerify();
    if (request.user.role === 'admin') return null;
  } catch (err) {
    // JWT verification failed, continue to error response
    request.log.debug('JWT verification failed for admin request:', err.message);
  }

  reply.code(403);
  return { error: { message: 'Unauthorized', type: 'forbidden' } };
}

export function registerAdminRoutes(app) {
  app.get('/admin/keys', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const keys = getAllApiKeys();
    return { keys };
  });

  app.post('/admin/keys', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const { name, team, tier, maxTokensPerMinute, maxDailyBudgetUsd, maxMonthlyBudgetUsd, allowedModels } = request.body || {};
    const result = createApiKey({
      name: name || 'New API Key',
      team: team || 'default',
      tier: tier || 'standard',
      maxTokensPerMinute: maxTokensPerMinute || 100000,
      maxDailyBudgetUsd: maxDailyBudgetUsd || 50,
      maxMonthlyBudgetUsd: maxMonthlyBudgetUsd || 1000,
      allowedModels: allowedModels || '*',
    });

    reply.code(201);
    return {
      message: 'API key created successfully',
      key: result,
      warning: 'Store the rawKey securely — it cannot be retrieved later.',
    };
  });

  app.put('/admin/keys/:id', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const { name, team, tier, maxTokensPerMinute, maxDailyBudgetUsd, maxMonthlyBudgetUsd, allowedModels } = request.body || {};
    const success = updateApiKey(request.params.id, {
      name, team, tier, maxTokensPerMinute, maxDailyBudgetUsd, maxMonthlyBudgetUsd, allowedModels
    });

    if (!success) {
      reply.code(404);
      return { error: { message: 'API key not found or no valid updates provided', type: 'not_found' } };
    }

    return { message: 'API key updated successfully' };
  });

  app.delete('/admin/keys/:id', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    revokeApiKey(request.params.id);
    return { message: 'API key revoked' };
  });

  // ─── Analytics ───

  app.get('/admin/analytics', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const days = Number.parseInt(request.query.days, 10) || 7;
    const apiKeyId = request.query.apiKeyId || null;
    return getUsageStats(apiKeyId, days);
  });

  app.get('/admin/requests', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const limit = Number.parseInt(request.query.limit, 10) || 50;
    return { requests: getRecentRequests(limit) };
  });

  // ─── Provider Health ───

  app.get('/admin/providers', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    return {
      configured: listAvailableProviders(),
      health: getProviderHealth(),
    };
  });

  app.post('/admin/providers/healthcheck', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const results = await runHealthChecks();
    return { results };
  });

  app.get('/admin/providers/config', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;
    return { configs: getAllProviderConfigs() };
  });

  app.post('/admin/providers/config/:provider', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;
    
    const { apiKey, baseUrl, enabled } = request.body || {};
    const enabled_val = enabled === undefined ? 1 : enabled;
    const success = saveProviderConfig(request.params.provider, apiKey, baseUrl, enabled_val);
    
    return { success, message: 'Provider configuration updated. In-memory hot swap applied.' };
  });

  // ─── Cache Management ───

  app.get('/admin/cache', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    return getCacheStatistics();
  });

  app.delete('/admin/cache', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const result = await invalidateCache();
    return { message: 'Cache cleared', ...result };
  });

  // ─── Rate Limits ───

  app.get('/admin/rate-limits', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    return getAllBucketStatuses();
  });

  app.post('/admin/rate-limits/reset/:keyId', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    const success = resetBucket(request.params.keyId);
    const message = success ? 'Bucket reset' : 'Bucket not found';
    return { success, message };
  });

  // ─── Model Pricing ───

  app.get('/admin/pricing', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    return { models: getAllPricing() };
  });

  // ─── System Info ───

  app.get('/admin/system', async (request, reply) => {
    const authErr = await requireAdmin(request, reply);
    if (authErr) return authErr;

    return {
      version: '1.0.0',
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      config: {
        cache: { enabled: config.cache.enabled, threshold: config.cache.semanticThreshold, ttl: config.cache.ttlSeconds },
        compression: { enabled: config.compression.enabled, threshold: config.compression.thresholdTokens },
        security: { piiMasking: config.security.piiMaskingEnabled, auditLog: config.security.auditLogEnabled },
        rateLimit: { globalTPM: config.rateLimit.globalTokensPerMinute, defaultKeyTPM: config.rateLimit.defaultKeyTokensPerMinute },
      },
    };
  });
}

export default registerAdminRoutes;
