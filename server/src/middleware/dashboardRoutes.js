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
  app.get('/api/metrics', async () => {
    return telemetry.getSnapshot();
  });

  // ─── Usage Analytics ───
  app.get('/api/analytics', async (request) => {
    const days = parseInt(request.query.days) || 7;
    return getUsageStats(null, days);
  });

  app.get('/api/analytics/keys', async () => {
    return { keys: getAllApiKeys() };
  });

  // ─── Recent Requests ───
  app.get('/api/requests', async (request) => {
    const limit = parseInt(request.query.limit) || 50;
    return { requests: getRecentRequests(limit) };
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
}

export default { registerDashboardRoutes };
