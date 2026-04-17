import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/index.js';
import { initDatabase } from '../src/core/database.js';
import config from '../src/config/index.js';

describe('NexusBroker Admin Routes — Authorization and Governance', () => {
  let app;

  beforeAll(async () => {
    await initDatabase();
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('Should allow admin access using the static admin API key', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/keys',
      headers: { Authorization: `Bearer ${config.admin.apiKey}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(Array.isArray(body.keys)).toBe(true);
  });

  it('Should reject invalid admin credentials', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/admin/keys',
      headers: { Authorization: 'Bearer invalid-admin-key' },
    });

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body).error.type).toBe('forbidden');
  });

  it('Should create a new API key via admin endpoint', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/keys',
      headers: { Authorization: `Bearer ${config.admin.apiKey}` },
      payload: {
        name: 'CI Test Key',
        team: 'integration',
        tier: 'standard',
        maxTokensPerMinute: 1000,
        maxDailyBudgetUsd: 10,
      },
    });

    expect(response.statusCode).toBe(201);
    const body = JSON.parse(response.body);
    expect(body.key).toBeDefined();
    expect(body.key.rawKey).toMatch(/^nb-/);
  });

  it('Should update an existing API key via admin endpoint', async () => {
    // First create a key
    const createResp = await app.inject({
      method: 'POST',
      url: '/admin/keys',
      headers: { Authorization: `Bearer ${config.admin.apiKey}` },
      payload: {
        name: 'Test Key for Update',
        team: 'test-team',
        tier: 'standard',
        maxTokensPerMinute: 5000,
        maxDailyBudgetUsd: 25,
      },
    });

    const createdKey = JSON.parse(createResp.body).key;
    expect(createResp.statusCode).toBe(201);

    // Now update it
    const updateResp = await app.inject({
      method: 'PUT',
      url: `/admin/keys/${createdKey.id}`,
      headers: { Authorization: `Bearer ${config.admin.apiKey}` },
      payload: {
        name: 'Updated Test Key',
        team: 'updated-team',
        maxTokensPerMinute: 10000,
        maxDailyBudgetUsd: 50,
      },
    });

    expect(updateResp.statusCode).toBe(200);
    const updateBody = JSON.parse(updateResp.body);
    expect(updateBody.message).toBe('API key updated successfully');

    // Verify the update by fetching all keys
    const listResp = await app.inject({
      method: 'GET',
      url: '/admin/keys',
      headers: { Authorization: `Bearer ${config.admin.apiKey}` },
    });

    const keys = JSON.parse(listResp.body).keys;
    const updatedKey = keys.find(k => k.id === createdKey.id);
    expect(updatedKey.name).toBe('Updated Test Key');
    expect(updatedKey.team).toBe('updated-team');
    expect(updatedKey.max_tokens_per_minute).toBe(10000);
    expect(updatedKey.max_daily_budget_usd).toBe(50);
  });

  it('Should allow admin JWT users to access system info', async () => {
    const loginResp = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@nexusbroker.corp', password: 'nexus_admin_2026' },
    });

    const token = JSON.parse(loginResp.body).token;
    const response = await app.inject({
      method: 'GET',
      url: '/admin/system',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.version).toBe('1.0.0');
    expect(body.config).toBeDefined();
  });

  it('Should allow dashboard users to read recent requests with org scoping', async () => {
    const loginResp = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@nexusbroker.corp', password: 'nexus_admin_2026' },
    });

    const token = JSON.parse(loginResp.body).token;
    const response = await app.inject({
      method: 'GET',
      url: '/api/requests?limit=1',
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(Array.isArray(body.requests)).toBe(true);
  });
});
