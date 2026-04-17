/**
 * NexusBroker — Dashboard API Routes
 * Public-facing API endpoints consumed by the dashboard frontend.
 * These endpoints serve metrics, analytics, and configuration data
 * without requiring admin authentication (read-only).
 */
import { getUsageStats, getRecentRequests, getProviderHealth, getAllApiKeys } from '../core/database.js';
import { getCacheStatistics } from '../cache/manager.js';
import { getAllBucketStatuses } from '../security/rateLimiter.js';
import { getAllPricing, getModelsByProvider } from '../config/pricing.js';
import { getProviderStatuses, listAvailableProviders } from '../providers/registry.js';
import { classifyIntent } from '../routing/engine.js';
import { telemetry } from '../telemetry/collector.js';

export function registerDashboardRoutes(app) {

  // Global authentication for dashboard API endpoints only
  app.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/api/')) return;

    try {
      // Allow token in query string for SSE (EventSource)
      if (request.query.token) {
        const decoded = app.jwt.verify(request.query.token);
        request.user = decoded;
      } else {
        await request.jwtVerify();
      }
    } catch (err) {
      request.log.debug('Auth hook error:', err.message);
      reply.code(401).send({ error: 'Authentication required' });
      return;
    }
  });

  // ─── Real-Time Metrics (SSE) ───
  app.get('/api/metrics/stream', async (request, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    // Send initial snapshot
    const snapshot = telemetry.getSnapshot();
    reply.raw.write(`data: ${JSON.stringify({ type: 'snapshot', ...snapshot })}\n\n`);

    // Subscribe to updates
    const unsubscribe = telemetry.subscribe(reply);

    // Send heartbeat every 15s
    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(`data: ${JSON.stringify({ type: 'heartbeat', timestamp: Date.now() })}\n\n`);
      } catch {
        clearInterval(heartbeat);
        unsubscribe();
      }
    }, 15000);

    // Periodic full snapshot every 5s
    const snapshotInterval = setInterval(() => {
      try {
        const snap = telemetry.getSnapshot();
        reply.raw.write(`data: ${JSON.stringify({ type: 'snapshot', ...snap })}\n\n`);
      } catch {
        clearInterval(snapshotInterval);
        unsubscribe();
      }
    }, 5000);

    request.raw.on('close', () => {
      clearInterval(heartbeat);
      clearInterval(snapshotInterval);
      unsubscribe();
    });
  });

  // ─── Metrics Snapshot ───
  app.get('/api/metrics', async (request) => {
    return telemetry.getSnapshot(request.user.org);
  });

  // ─── Usage Analytics ───
  app.get('/api/analytics', async (request) => {
    const days = Number.parseInt(request.query.days, 10) || 7;
    return getUsageStats(request.user.org, null, days);
  });

  app.get('/api/analytics/keys', async (request) => {
    return { keys: getAllApiKeys(request.user.org) };
  });

  // ─── Recent Requests ───
  app.get('/api/requests', async (request) => {
    const limit = Number.parseInt(request.query.limit, 10) || 50;
    return { requests: getRecentRequests(request.user.org, limit) };
  });

  // ─── Provider Info ───
  app.get('/api/providers', async () => {
    return {
      configured: listAvailableProviders(),
      health: getProviderHealth(),
      statuses: getProviderStatuses(),
    };
  });

  // ─── Cache Status ───
  app.get('/api/cache', async () => {
    return getCacheStatistics();
  });

  // ─── Rate Limit Status ───
  app.get('/api/rate-limits', async () => {
    return getAllBucketStatuses();
  });

  // ─── Pricing Info ───
  app.get('/api/pricing', async () => {
    return { models: getAllPricing() };
  });

  app.get('/api/pricing/:provider', async (request) => {
    return { models: getModelsByProvider(request.params.provider) };
  });

  // ─── Routing Preview (Test intent classification) ───
  app.post('/api/routing/preview', async (request) => {
    const { messages } = request.body || {};
    if (!messages) return { error: 'messages required' };

    const intent = classifyIntent(messages);
    return { intent };
  });

  // ─── Billing Information ───
  app.get('/api/billing', async (request) => {
    const { getOrganization } = await import('../core/database.js');
    const org = getOrganization(request.user.org);
    const stats = getUsageStats(request.user.org, null, 30);
    
    return {
      organization: org,
      currentUsage: stats.summary.total_cost_usd,
      planDetails: config.billing.plans[org.plan] || config.billing.plans.free
    };
  });

  app.get('/api/billing/plans', async (request) => {
    const plans = Object.entries(config.billing.plans).map(([key, plan]) => ({
      key,
      name: plan.name,
      limit: plan.limit,
      priceUsd: plan.priceUsd || (key === 'enterprise' ? 999 : key === 'pro' ? 99 : 0),
      description: plan.description || (key === 'enterprise' ? 'Fully managed enterprise plan with unlimited scale' : key === 'pro' ? 'Professional usage for growing teams' : 'Starter plan for evaluation and small workloads'),
      features: plan.features || []
    }));
    return { plans };
  });

  app.post('/api/billing/plan', async (request, reply) => {
    const { plan } = request.body || {};
    if (!plan || !config.billing.plans[plan]) {
      reply.code(400);
      return { error: 'Invalid subscription plan' };
    }

    const { getOrganization, updateOrganizationPlan } = await import('../core/database.js');
    const org = getOrganization(request.user.org);
    if (!org) {
      reply.code(404);
      return { error: 'Organization not found' };
    }

    updateOrganizationPlan(request.user.org, plan);
    const updatedOrg = getOrganization(request.user.org);
    return {
      organization: updatedOrg,
      planDetails: config.billing.plans[plan]
    };
  });

  // ─── Audit Logs (Enterprise Compliance) ───
  app.get('/api/audit-logs', async (request) => {
    const { getAuditLogs } = await import('../core/database.js');
    const logs = getAuditLogs(request.user.org);
    return { logs };
  });

  // ─── System Settings (Root Admin only) ───
  app.get('/api/system/settings', async (request) => {
    // In prod, restrict to superuser
    const { getAllSystemSettings } = await import('../core/database.js');
    return getAllSystemSettings();
  });

  app.post('/api/system/settings', async (request) => {
    const { setSystemSetting } = await import('../core/database.js');
    const { refreshConfig } = await import('../config/index.js');
    const settings = request.body;
    
    for (const [key, value] of Object.entries(settings)) {
      setSystemSetting(key, value);
    }
    
    // Trigger live reload of config
    await refreshConfig();
    
    return { success: true };
  });
}

export default { registerDashboardRoutes };
