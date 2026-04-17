/**
 * NexusBroker — Main Server Entry Point
 * High-performance Fastify server implementing the AI Broker proxy pattern.
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import fastifyJwt from '@fastify/jwt';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';

import config from './config/index.js';
import { initDatabase } from './core/database.js';
import { registerProxyRoutes } from './middleware/proxyHandler.js';
import registerAdminRoutes from './middleware/adminRoutes.js';
import { registerDashboardRoutes } from './middleware/dashboardRoutes.js';
import registerAuthRoutes from './middleware/authRoutes.js';
import { initBillingTasks } from './core/billing.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Ensure data directory exists
const dataDir = resolve(__dirname, '../data');
if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });

export async function buildApp() {
  const app = Fastify({
    logger: {
      level: config.server.logLevel,
      transport: config.server.env === 'development' ? {
        target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss' },
      } : undefined,
    },
    bodyLimit: 10 * 1024 * 1024,
    requestTimeout: 300000,
  });

  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Api-Key', 'X-Routing-Strategy', 'X-Budget-Check'],
  });

  await app.register(fastifyJwt, {
    secret: config.server.jwtSecret || 'nexus-broker-super-secret-key-replace-in-prod'
  });

  app.decorate('authenticate', async (request, reply) => {
    try { await request.jwtVerify(); } catch (err) { reply.send(err); }
  });

  const dashboardDist = resolve(__dirname, '../../dashboard/dist');
  if (existsSync(dashboardDist)) {
    await app.register(fastifyStatic, { root: dashboardDist, prefix: '/dashboard/' });
  }

  registerProxyRoutes(app);
  registerAdminRoutes(app);
  registerDashboardRoutes(app);
  await app.register(registerAuthRoutes);

  app.get('/health', async () => ({ status: 'healthy', version: '1.0.0', uptime: process.uptime() }));
  app.get('/', async (request, reply) => { reply.redirect('/dashboard/'); });

  return app;
}

if (process.env.NODE_ENV !== 'test') {
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║           NexusBroker — AI API Broker v1.0          ║');
  console.log('║     Enterprise Cost Optimization & Routing Engine   ║');
  console.log('╚══════════════════════════════════════════════════════╝');

  await initDatabase();
  initBillingTasks();

  const app = await buildApp();

  try {
    await app.listen({ port: config.server.port, host: config.server.host });
    console.log(`\n🚀 NexusBroker PRO active on http://localhost:${config.server.port}`);
    console.log(`✓ Dashboard:  http://localhost:${config.server.port}/dashboard/`);
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
