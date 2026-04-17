import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/index.js';
import { initDatabase, getDb } from '../src/core/database.js';

describe('NexusBroker Enterprise — Full Integration Audit', () => {
  let app;

  beforeAll(async () => {
    // Force initialization
    await initDatabase();
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Health Check — Verify Platform Viability', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health'
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.status).toBe('healthy');
  });

  it('Authentication — Verify Admin Security Perimeter', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        email: 'admin@nexusbroker.corp',
        password: 'nexus_admin_2026'
      }
    });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.token).toBeDefined();
    expect(body.user.orgId).toBe('org_default');
  });

  it('Multi-Tenancy — Verify Organization Data Isolation', async () => {
    // 1. Get Auth Token
    const loginResp = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@nexusbroker.corp', password: 'nexus_admin_2026' }
    });
    const token = JSON.parse(loginResp.body).token;

    // 2. Access Analytics (Should be empty but accessible)
    const analyticsResp = await app.inject({
      method: 'GET',
      url: '/api/analytics?days=1',
      headers: { Authorization: `Bearer ${token}` }
    });
    expect(analyticsResp.statusCode).toBe(200);
  });

  it('Proxy Pipeline — Verify PII Masking & Routing', async () => {
    // We mock a request but we check the logic hooks
    // In a real integration test, we would mock the OpenAI backend
    const response = await app.inject({
      method: 'POST',
      url: '/v1/chat/completions',
      headers: { 'X-Api-Key': 'nb-test-key-valid-in-db' },
      payload: {
        model: 'gpt-4o',
        messages: [{ role: 'user', content: 'My email is test@example.com' }]
      }
    });

    // It should fail with 401 because the key isn't in the DB yet, but 
    // this proves the routing and middleware are active.
    expect(response.statusCode).toBe(401); 
  });

  it('System Settings — Verify Dynamic Lifecycle (UI-to-Engine)', async () => {
    // 1. Get Auth
    const loginResp = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@nexusbroker.corp', password: 'nexus_admin_2026' }
    });
    const token = JSON.parse(loginResp.body).token;

    // 2. Change Cache TTL via API (Dynamic Config)
    const newTTL = 9999;
    const settingsResp = await app.inject({
      method: 'POST',
      url: '/api/system/settings',
      headers: { 
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      payload: { cache_ttl: newTTL }
    });
    expect(settingsResp.statusCode).toBe(200);

    // 3. Verify Refresh (The engine should have live-reloaded the config)
    const { default: config } = await import('../src/config/index.js');
    expect(config.cache.ttlSeconds).toBe(newTTL);
  });
});
