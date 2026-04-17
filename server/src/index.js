/**
 * NexusBroker — Main Server Entry Point
 * High-performance Fastify server implementing the AI Broker proxy pattern.
 */
import Fastify from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { existsSync, mkdirSync } from 'fs';

import config from './config/index.js';
import { initDatabase } from './core/database.js';
import { registerProxyRoutes } from './middleware/proxyHandler.js';
import { registerAdminRoutes } from './middleware/adminRoutes.js';
import { registerDashboardRoutes } from './middleware/dashboardRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Ensure data directory exists
const dataDir = resolve(__dirname, '../data');
if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });

async function start() {
  // Initialize database
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║           NexusBroker — AI API Broker v1.0          ║');
  console.log('║     Enterprise Cost Optimization & Routing Engine   ║');
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('');

  const db = initDatabase();
  console.log('✓ Database initialized');

  // Create Fastify instance
  const app = Fastify({
    logger: {
      level: config.server.logLevel,
      transport: config.server.env === 'development' ? {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss' },
      } : undefined,
    },
    bodyLimit: 10 * 1024 * 1024, // 10MB for large prompts
    requestTimeout: 300000, // 5 min for long-running LLM requests
  });

  // CORS
  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Api-Key', 'X-Routing-Strategy', 'X-Budget-Check'],
  });

  // Serve dashboard static files (production)
  const dashboardDist = resolve(__dirname, '../../dashboard/dist');
  if (existsSync(dashboardDist)) {
    await app.register(fastifyStatic, {
      root: dashboardDist,
      prefix: '/dashboard/',
    });
  }

  // Register route handlers
  registerProxyRoutes(app);
  registerAdminRoutes(app);
  registerDashboardRoutes(app);

  // Health check
  app.get('/health', async () => ({
    status: 'healthy',
    version: '1.0.0',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  }));

  // Root redirect
  app.get('/', async (request, reply) => {
    reply.redirect('/dashboard/');
  });

  // Start server
  try {
    await app.listen({ port: config.server.port, host: config.server.host });
    console.log('');
    console.log(`✓ Server listening on http://localhost:${config.server.port}`);
    console.log(`✓ Dashboard:  http://localhost:${config.server.port}/dashboard/`);
    console.log(`✓ Proxy API:  http://localhost:${config.server.port}/v1/chat/completions`);
    console.log(`✓ Admin API:  http://localhost:${config.server.port}/admin/`);
    console.log(`✓ Metrics:    http://localhost:${config.server.port}/api/metrics`);
    console.log('');
    console.log('Provider Status:');
    console.log(`  OpenAI:    ${config.providers.openai.apiKey ? '✓ Configured' : '✗ Not configured'}`);
    console.log(`  Anthropic: ${config.providers.anthropic.apiKey ? '✓ Configured' : '✗ Not configured'}`);
    console.log(`  Google:    ${config.providers.google.apiKey ? '✓ Configured' : '✗ Not configured'}`);
    console.log(`  Ollama:    ✓ ${config.providers.ollama.baseUrl}`);
    console.log('');
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

start();
