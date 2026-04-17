import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../src/index.js';
import { initDatabase } from '../src/core/database.js';

describe('NexusBroker Authentication Hardening — Security Audit', () => {
  let app;

  beforeAll(async () => {
    await initDatabase();
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('Login Vector Protocol', () => {
    it('Success — Should login with default admin credentials', async () => {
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
      expect(body.user.email).toBe('admin@nexusbroker.corp');
    });

    it('Failure — Should reject incorrect password', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: {
          email: 'admin@nexusbroker.corp',
          password: 'wrong_password_123'
        }
      });
      expect(response.statusCode).toBe(401);
      expect(JSON.parse(response.body).error).toBe('Invalid credentials');
    });

    it('Failure — Should reject non-existent user email', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: {
          email: 'hacker@malicious.com',
          password: 'any_password'
        }
      });
      expect(response.statusCode).toBe(401);
    });

    it('Failure — Should reject missing fields', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: 'admin@nexusbroker.corp' }
      });
      expect(response.statusCode).toBe(400);
    });

    it('Security — Should be resilient to SQL Injection in email', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: {
          email: "' OR 1=1 --",
          password: 'password'
        }
      });
      expect(response.statusCode).toBe(401);
    });
  });

  describe('Session Persistence Protocol', () => {
    it('Verification — Should validate /auth/me with valid JWT', async () => {
      // 1. Login
      const loginResp = await app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { email: 'admin@nexusbroker.corp', password: 'nexus_admin_2026' }
      });
      const token = JSON.parse(loginResp.body).token;

      // 2. Check me
      const meResp = await app.inject({
        method: 'GET',
        url: '/auth/me',
        headers: { Authorization: `Bearer ${token}` }
      });
      expect(meResp.statusCode).toBe(200);
      expect(JSON.parse(meResp.body).user.email).toBe('admin@nexusbroker.corp');
    });

    it('Verification — Should reject expired/invalid JWT', async () => {
      const meResp = await app.inject({
        method: 'GET',
        url: '/auth/me',
        headers: { Authorization: `Bearer invalid-token-string` }
      });
      expect(meResp.statusCode).toBe(401);
    });
  });
});
