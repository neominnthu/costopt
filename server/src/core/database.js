/**
 * NexusBroker — Database Layer (sql.js — Pure JS SQLite)
 * Schema initialization and query helpers for persistent state management.
 */
import config from '../config/index.js';
import initSqlJs from 'sql.js';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DATA_DIR = resolve(__dirname, '../../data');
const DB_PATH = resolve(DATA_DIR, 'nexusbroker.db');

let db;
let saveTimer = null;

// Telemetry Request Buffer
const logBuffer = [];
const logFlushInterval = setInterval(flushLogBuffer, 2000);
// Prevent Node from hanging on this interval
if (logFlushInterval.unref) logFlushInterval.unref();

function flushLogBuffer() {
  if (logBuffer.length === 0 || !db) return;
  
  const currentBatch = logBuffer.splice(0, logBuffer.length);
  
  try {
    db.run('BEGIN TRANSACTION;');
    
    for (const data of currentBatch) {
      const id = data.id;
      db.run(`
        INSERT INTO request_log (id, api_key_id, model, provider, routing_strategy, input_tokens, output_tokens, total_tokens, 
          input_cost_usd, output_cost_usd, total_cost_usd, latency_ms, cache_hit, cache_type, compressed, compression_ratio,
          intelligence_reasoning, pii_detected, pii_fields_masked, status_code, error_message, user_agent, ip_address)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        id, data.apiKeyId || null, data.model || 'unknown', data.provider || 'unknown', data.routingStrategy || 'direct', 
        data.inputTokens || 0, data.outputTokens || 0, (data.inputTokens || 0) + (data.outputTokens || 0), data.inputCostUsd || 0, 
        data.outputCostUsd || 0, data.totalCostUsd || 0, data.latencyMs || 0, data.cacheHit ? 1 : 0, data.cacheType || null, 
        data.compressed ? 1 : 0, data.compressionRatio || 1, data.intelligenceReasoning || null, data.piiDetected ? 1 : 0, 
        data.piiFieldsMasked || 0, data.statusCode || 200, data.errorMessage || null, data.userAgent || null, data.ipAddress || null,
      ]);

      if (data.apiKeyId) {
        const today = new Date().toISOString().split('T')[0];
        const existing = get('SELECT id FROM budget_usage WHERE api_key_id = ? AND date = ?', [data.apiKeyId, today]);
        if (existing) {
          db.run(`UPDATE budget_usage SET tokens_used = tokens_used + ?, cost_usd = cost_usd + ?, request_count = request_count + 1 WHERE api_key_id = ? AND date = ?`, 
            [(data.inputTokens || 0) + (data.outputTokens || 0), data.totalCostUsd || 0, data.apiKeyId, today]);
        } else {
          db.run(`INSERT INTO budget_usage (api_key_id, date, tokens_used, cost_usd, request_count) VALUES (?, ?, ?, ?, 1)`, 
            [data.apiKeyId, today, (data.inputTokens || 0) + (data.outputTokens || 0), data.totalCostUsd || 0]);
        }
      }

      if (data.provider && data.provider !== 'unknown') {
        const isError = data.statusCode >= 400;
        const health = get('SELECT * FROM provider_health WHERE provider = ?', [data.provider]);
        if (health) {
          const newTotalReqs = (health.total_requests || 0) + 1;
          const newTotalErrors = (health.total_errors || 0) + (isError ? 1 : 0);
          const newAvgLatency = Math.round(((health.avg_latency_ms || 0) * (health.total_requests || 0) + (data.latencyMs || 0)) / newTotalReqs);
          db.run(`UPDATE provider_health SET status = ?, last_check = datetime('now'), total_requests = ?, total_errors = ?, error_rate = ?, avg_latency_ms = ?, last_error = CASE WHEN ? THEN ? ELSE last_error END, updated_at = datetime('now') WHERE provider = ?`, 
            [isError ? 'degraded' : 'healthy', newTotalReqs, newTotalErrors, newTotalErrors / newTotalReqs, newAvgLatency, isError ? 1 : 0, data.errorMessage || null, data.provider]);
        }
      }
    }
    
    db.run('COMMIT;');
    scheduleSave();
  } catch (err) {
    db.run('ROLLBACK;');
    console.error('Async buffer flush failed:', err.message);
  }
}


/**
 * Save database to disk (debounced)
 */
function saveToDisk() {
  if (!db) return;
  try {
    const data = db.export();
    writeFileSync(DB_PATH, Buffer.from(data));
  } catch (err) {
    console.error('DB save error:', err.message);
  }
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveToDisk, 2000);
}

/**
 * Helper: run a statement that returns no rows
 */
function run(sql, params = []) {
  db.run(sql, params);
  scheduleSave();
}

/**
 * Helper: get a single row
 */
function get(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  if (stmt.step()) {
    const cols = stmt.getColumnNames();
    const vals = stmt.get();
    stmt.free();
    const row = {};
    cols.forEach((c, i) => { row[c] = vals[i]; });
    return row;
  }
  stmt.free();
  return null;
}

/**
 * Helper: get all rows
 */
function all(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    const cols = stmt.getColumnNames();
    const vals = stmt.get();
    const row = {};
    cols.forEach((c, i) => { row[c] = vals[i]; });
    rows.push(row);
  }
  stmt.free();
  return rows;
}

/**
 * Initialize database with schema
 */
export async function initDatabase() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });

  const SQL = await initSqlJs();

  // Load existing database or create new
  if (existsSync(DB_PATH)) {
    const buffer = readFileSync(DB_PATH);
    db = new SQL.Database(buffer);
  } else {
    db = new SQL.Database();
  }

  db.run('PRAGMA journal_mode = WAL');
  db.run('PRAGMA foreign_keys = ON');

  db.run(`
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      plan TEXT DEFAULT 'free',
      stripe_customer_id TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      key_hash TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      team TEXT DEFAULT 'default',
      tier TEXT DEFAULT 'standard',
      created_at TEXT DEFAULT (datetime('now')),
      revoked_at TEXT,
      max_tokens_per_minute INTEGER DEFAULT 100000,
      max_daily_budget_usd REAL DEFAULT 50.0,
      max_monthly_budget_usd REAL DEFAULT 1000.0,
      allowed_models TEXT DEFAULT '*',
      metadata TEXT DEFAULT '{}'
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS request_log (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      api_key_id TEXT,
      timestamp TEXT DEFAULT (datetime('now')),
      model TEXT NOT NULL,
      provider TEXT NOT NULL,
      routing_strategy TEXT DEFAULT 'direct',
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      input_cost_usd REAL DEFAULT 0.0,
      output_cost_usd REAL DEFAULT 0.0,
      total_cost_usd REAL DEFAULT 0.0,
      latency_ms INTEGER DEFAULT 0,
      cache_hit INTEGER DEFAULT 0,
      cache_type TEXT,
      compressed INTEGER DEFAULT 0,
      compression_ratio REAL DEFAULT 1.0,
      intelligence_reasoning TEXT,
      pii_detected INTEGER DEFAULT 0,
      pii_fields_masked INTEGER DEFAULT 0,
      status_code INTEGER DEFAULT 200,
      error_message TEXT,
      user_agent TEXT,
      ip_address TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS budget_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_id TEXT NOT NULL,
      api_key_id TEXT NOT NULL,
      date TEXT NOT NULL,
      tokens_used INTEGER DEFAULT 0,
      cost_usd REAL DEFAULT 0.0,
      request_count INTEGER DEFAULT 0,
      UNIQUE(org_id, api_key_id, date)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS cache_entries (
      id TEXT PRIMARY KEY,
      cache_key TEXT UNIQUE NOT NULL,
      model TEXT NOT NULL,
      prompt_hash TEXT NOT NULL,
      response TEXT NOT NULL,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      embedding TEXT,
      embedding_model TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      hit_count INTEGER DEFAULT 0,
      last_hit_at TEXT
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS provider_health (
      provider TEXT PRIMARY KEY,
      status TEXT DEFAULT 'healthy',
      last_check TEXT,
      avg_latency_ms INTEGER DEFAULT 0,
      error_rate REAL DEFAULT 0.0,
      total_requests INTEGER DEFAULT 0,
      total_errors INTEGER DEFAULT 0,
      last_error TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS provider_config (
      provider TEXT PRIMARY KEY,
      api_key TEXT,
      base_url TEXT,
      enabled INTEGER DEFAULT 1,
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS routing_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      priority INTEGER DEFAULT 100,
      strategy TEXT NOT NULL,
      conditions TEXT NOT NULL,
      target_model TEXT,
      target_tier TEXT,
      enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'user',
      created_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      metadata TEXT,
      ip_address TEXT,
      timestamp TEXT DEFAULT (datetime('now'))
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // Create indexes (silently ignore if already exist)
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_request_log_timestamp ON request_log(timestamp)',
    'CREATE INDEX IF NOT EXISTS idx_request_log_api_key ON request_log(api_key_id)',
    'CREATE INDEX IF NOT EXISTS idx_request_log_model ON request_log(model)',
    'CREATE INDEX IF NOT EXISTS idx_budget_usage_date ON budget_usage(api_key_id, date)',
    'CREATE INDEX IF NOT EXISTS idx_cache_key ON cache_entries(cache_key)',
    'CREATE INDEX IF NOT EXISTS idx_cache_expires ON cache_entries(expires_at)',
  ];
  for (const idx of indexes) {
    try { db.run(idx); } catch { /* ignore */ }
  }

  // Multi-tenant migration logic for existing DBs
  try { db.run('ALTER TABLE api_keys ADD COLUMN org_id TEXT'); } catch {}
  try { db.run('ALTER TABLE users ADD COLUMN org_id TEXT'); } catch {}
  try { db.run('ALTER TABLE request_log ADD COLUMN org_id TEXT'); } catch {}
  try { db.run('ALTER TABLE budget_usage ADD COLUMN org_id TEXT'); } catch {}
  try { db.run('ALTER TABLE cache_entries ADD COLUMN embedding TEXT'); } catch {}
  try { db.run('ALTER TABLE cache_entries ADD COLUMN embedding_model TEXT'); } catch {}
  try { db.run('ALTER TABLE api_keys ADD COLUMN updated_at TEXT'); } catch {}

  // Seed default Organization
  const defaultOrgId = 'org_default';
  const orgExists = get('SELECT id FROM organizations WHERE id = ?', [defaultOrgId]);
  if (!orgExists) {
    run('INSERT INTO organizations (id, name, plan) VALUES (?, ?, ?)', [defaultOrgId, 'Global Corporate Org', 'enterprise']);
    console.log('[Database] Seeded default organization');
  }

  // Update orphaned records to default org
  try {
    run('UPDATE api_keys SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
    run('UPDATE users SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
    run('UPDATE request_log SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
    run('UPDATE budget_usage SET org_id = ? WHERE org_id IS NULL', [defaultOrgId]);
  } catch {}

  // Seed default admin key if none exists
  const keyCount = get('SELECT COUNT(*) as count FROM api_keys');
  if (!keyCount || keyCount.count === 0) {
    createApiKey({
      name: 'Default Admin Key',
      team: 'admin',
      tier: 'unlimited',
      maxTokensPerMinute: 999999999,
      maxDailyBudgetUsd: 999999,
      maxMonthlyBudgetUsd: 9999999,
      allowedModels: '*',
    });
  }

  // Initialize provider health entries
  const providers = ['openai', 'anthropic', 'google', 'ollama', 'groq', 'mistral'];
  for (const p of providers) {
    const existing = get('SELECT provider FROM provider_health WHERE provider = ?', [p]);
    if (!existing) {
      run("INSERT INTO provider_health (provider, status, last_check, updated_at) VALUES (?, 'unknown', datetime('now'), datetime('now'))", [p]);
    }
  }

  // Load provider configs back into memory config
  const configs = all('SELECT * FROM provider_config');
  for (const c of configs) {
    if (config.providers[c.provider]) {
      if (c.api_key) config.providers[c.provider].apiKey = c.api_key;
      if (c.base_url) config.providers[c.provider].baseUrl = c.base_url;
      config.providers[c.provider].enabled = c.enabled === 1;
    }
  }

  // Create default admin user if missing
  const adminEmail = 'admin@nexusbroker.corp';
  const adminUser = getUserByEmail(adminEmail);
  if (!adminUser) {
    const adminId = uuidv4();
    const adminPass = 'nexus_admin_2026'; // Default password
    const hashed = bcrypt.hashSync(adminPass, 10);
    createUser(adminId, adminEmail, hashed, 'admin', defaultOrgId);
    console.log(`[Database] Initialized default admin: ${adminEmail} / ${adminPass}`);
  }

  saveToDisk();
  return db;
}

/**
 * Get the database instance
 */
export function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDatabase() first.');
  return db;
}

// ─── API Key Operations ───

function hashKey(key) {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    const char = key.codePointAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return 'h_' + Math.abs(hash).toString(36);
}

export function createApiKey(opts = {}) {
  const id = uuidv4();
  const rawKey = `nb-${uuidv4().replaceAll('-', '')}`;
  const keyHash = hashKey(rawKey);
  const orgId = opts.orgId || 'org_default';

  run(`
    INSERT INTO api_keys (id, org_id, key_hash, name, team, tier, max_tokens_per_minute, max_daily_budget_usd, max_monthly_budget_usd, allowed_models)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    id, orgId, keyHash,
    opts.name || 'Unnamed Key',
    opts.team || 'default',
    opts.tier || 'standard',
    opts.maxTokensPerMinute || 100000,
    opts.maxDailyBudgetUsd || 50,
    opts.maxMonthlyBudgetUsd || 1000,
    opts.allowedModels || '*',
  ]);

  return { id, rawKey, keyHash, name: opts.name, orgId };
}

export function validateApiKey(rawKey) {
  const keyHash = hashKey(rawKey);
  return get('SELECT * FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL', [keyHash]);
}

export function getAllApiKeys(orgId = null) {
  const where = orgId ? 'WHERE org_id = ?' : '';
  const params = orgId ? [orgId] : [];
  return all(`SELECT id, name, team, tier, created_at, revoked_at, max_tokens_per_minute, max_daily_budget_usd, max_monthly_budget_usd, allowed_models FROM api_keys ${where} ORDER BY created_at DESC`, params);
}

export function revokeApiKey(id) {
  run("UPDATE api_keys SET revoked_at = datetime('now') WHERE id = ?", [id]);
}

export function updateApiKey(id, opts = {}) {
  const updates = [];
  const params = [];

  if (opts.name !== undefined) {
    updates.push('name = ?');
    params.push(opts.name);
  }
  if (opts.team !== undefined) {
    updates.push('team = ?');
    params.push(opts.team);
  }
  if (opts.tier !== undefined) {
    updates.push('tier = ?');
    params.push(opts.tier);
  }
  if (opts.maxTokensPerMinute !== undefined) {
    updates.push('max_tokens_per_minute = ?');
    params.push(opts.maxTokensPerMinute);
  }
  if (opts.maxDailyBudgetUsd !== undefined) {
    updates.push('max_daily_budget_usd = ?');
    params.push(opts.maxDailyBudgetUsd);
  }
  if (opts.maxMonthlyBudgetUsd !== undefined) {
    updates.push('max_monthly_budget_usd = ?');
    params.push(opts.maxMonthlyBudgetUsd);
  }
  if (opts.allowedModels !== undefined) {
    updates.push('allowed_models = ?');
    params.push(opts.allowedModels);
  }

  if (updates.length === 0) return false;

  params.push(id);
  run(`UPDATE api_keys SET ${updates.join(', ')}, updated_at = datetime('now') WHERE id = ? AND revoked_at IS NULL`, params);
  return true;
}

// ─── Request Logging ───

export function logRequest(data) {
  const id = uuidv4();
  // Ensure org_id is present, fallback to default if missing (should not happen in prod)
  const entry = { 
    ...data, 
    id, 
    org_id: data.org_id || 'org_default' 
  };
  logBuffer.push(entry);
  return id;
}

// ─── Analytics Queries ───

export function getUsageStats(orgId = null, apiKeyId = null, days = 7) {
  const params = [];
  let whereClause = `WHERE timestamp >= datetime('now', '-${days} days')`;
  
  if (orgId) {
    whereClause += ' AND org_id = ?';
    params.push(orgId);
  }
  
  if (apiKeyId) {
    whereClause += ' AND api_key_id = ?';
    params.push(apiKeyId);
  }

  const summary = get(`
    SELECT 
      COUNT(*) as total_requests,
      COALESCE(SUM(input_tokens), 0) as total_input_tokens,
      COALESCE(SUM(output_tokens), 0) as total_output_tokens,
      COALESCE(SUM(total_tokens), 0) as total_tokens,
      COALESCE(SUM(total_cost_usd), 0) as total_cost_usd,
      COALESCE(AVG(latency_ms), 0) as avg_latency_ms,
      COALESCE(SUM(CASE WHEN cache_hit = 1 THEN 1 ELSE 0 END), 0) as cache_hits,
      COALESCE(SUM(CASE WHEN compressed = 1 THEN 1 ELSE 0 END), 0) as compressed_requests,
      COALESCE(SUM(CASE WHEN pii_detected = 1 THEN 1 ELSE 0 END), 0) as pii_detected_count,
      COALESCE(AVG(compression_ratio), 1) as avg_compression_ratio
    FROM request_log ${whereClause}
  `, params) || {};

  const byModel = all(`
    SELECT model, provider,
      COUNT(*) as requests,
      COALESCE(SUM(total_tokens), 0) as tokens,
      COALESCE(SUM(total_cost_usd), 0) as cost_usd,
      COALESCE(AVG(latency_ms), 0) as avg_latency_ms
    FROM request_log ${whereClause}
    GROUP BY model, provider
    ORDER BY cost_usd DESC
  `, params);

  const byDay = all(`
    SELECT date(timestamp) as day,
      COUNT(*) as requests,
      COALESCE(SUM(total_tokens), 0) as tokens,
      COALESCE(SUM(total_cost_usd), 0) as cost_usd,
      COALESCE(SUM(CASE WHEN cache_hit = 1 THEN 1 ELSE 0 END), 0) as cache_hits
    FROM request_log ${whereClause}
    GROUP BY date(timestamp)
    ORDER BY day
  `, params);

  const byStrategy = all(`
    SELECT routing_strategy,
      COUNT(*) as requests,
      COALESCE(SUM(total_cost_usd), 0) as cost_usd,
      COALESCE(AVG(latency_ms), 0) as avg_latency_ms
    FROM request_log ${whereClause}
    GROUP BY routing_strategy
  `, params);

  return { summary, byModel, byDay, byStrategy };
}

export function getBudgetStatus(apiKeyId, orgId = 'org_default') {
  const today = new Date().toISOString().split('T')[0];
  const firstOfMonth = today.substring(0, 7) + '-01';

  const dailyUsage = get(
    'SELECT COALESCE(SUM(cost_usd), 0) as cost, COALESCE(SUM(tokens_used), 0) as tokens FROM budget_usage WHERE api_key_id = ? AND org_id = ? AND date = ?',
    [apiKeyId, orgId, today]
  ) || { cost: 0, tokens: 0 };

  const monthlyUsage = get(
    'SELECT COALESCE(SUM(cost_usd), 0) as cost, COALESCE(SUM(tokens_used), 0) as tokens FROM budget_usage WHERE api_key_id = ? AND org_id = ? AND date >= ?',
    [apiKeyId, orgId, firstOfMonth]
  ) || { cost: 0, tokens: 0 };

  return { daily: dailyUsage, monthly: monthlyUsage };
}

export function getProviderHealth() {
  return all('SELECT * FROM provider_health ORDER BY provider');
}

// ─── Provider Config Operations ───

export function getProviderConfig(provider) {
  return get('SELECT * FROM provider_config WHERE provider = ?', [provider]);
}

export function getAllProviderConfigs() {
  return all('SELECT * FROM provider_config');
}

export function saveProviderConfig(provider, apiKey, baseUrl, enabled = 1) {
  run(`
    INSERT OR REPLACE INTO provider_config (provider, api_key, base_url, enabled, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
  `, [provider, apiKey, baseUrl, enabled]);

  // Hot swap in memory config
  if (!config.providers[provider]) config.providers[provider] = {};
  if (apiKey !== undefined) config.providers[provider].apiKey = apiKey;
  if (baseUrl !== undefined) config.providers[provider].baseUrl = baseUrl;
  config.providers[provider].enabled = enabled === 1;

  return true;
}

// ─── Organization Operations ───

export function getOrganization(id) {
  return get('SELECT * FROM organizations WHERE id = ?', [id]);
}

export function updateOrganizationPlan(id, plan) {
  run('UPDATE organizations SET plan = ? WHERE id = ?', [plan, id]);
}

// ─── User Operations ───

export function getUserByEmail(email) {
  return get('SELECT * FROM users WHERE email = ?', [email]);
}

export function getUserById(id) {
  return get('SELECT id, email, role, created_at FROM users WHERE id = ?', [id]);
}

export function createUser(id, email, passwordHash, role = 'user', orgId = 'org_default') {
  run(`
    INSERT INTO users (id, org_id, email, password_hash, role)
    VALUES (?, ?, ?, ?, ?)
  `, [id, orgId, email, passwordHash, role]);
  return { id, orgId, email, role };
}

export function getRecentRequests(orgId = null, limit = 50) {
  const where = orgId ? 'WHERE org_id = ?' : '';
  const params = orgId ? [orgId, limit] : [limit];
  
  return all(`
    SELECT id, api_key_id, timestamp, model, provider, routing_strategy,
      input_tokens, output_tokens, total_cost_usd, latency_ms,
      cache_hit, cache_type, compressed, pii_detected, status_code
    FROM request_log ${where} ORDER BY timestamp DESC LIMIT ?
  `, params);
}

// ─── Cache DB Operations ───

export function getCacheEntry(cacheKey) {
  return get("SELECT * FROM cache_entries WHERE cache_key = ? AND expires_at > datetime('now')", [cacheKey]);
}

export function setCacheEntry(entry) {
  const id = uuidv4();
  run(`
    INSERT OR REPLACE INTO cache_entries (id, cache_key, model, prompt_hash, response, input_tokens, output_tokens, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+' || ? || ' seconds'))
  `, [id, entry.cacheKey, entry.model, entry.promptHash, entry.response, entry.inputTokens || 0, entry.outputTokens || 0, entry.ttl || 3600]);
  return id;
}

export function incrementCacheHit(cacheKey) {
  run("UPDATE cache_entries SET hit_count = hit_count + 1, last_hit_at = datetime('now') WHERE cache_key = ?", [cacheKey]);
}

export function getCacheStats() {
  return get(`
    SELECT 
      COUNT(*) as total_entries,
      COALESCE(SUM(hit_count), 0) as total_hits,
      COALESCE(SUM(CASE WHEN expires_at > datetime('now') THEN 1 ELSE 0 END), 0) as active_entries,
      COALESCE(AVG(hit_count), 0) as avg_hits_per_entry
    FROM cache_entries
  `) || {};
}

export function cleanExpiredCache() {
  run("DELETE FROM cache_entries WHERE expires_at <= datetime('now')");
}

export function logAuditEvent(data) {
  const id = uuidv4();
  run(`
    INSERT INTO audit_log (id, org_id, user_id, action, entity_type, entity_id, metadata, ip_address)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    id, 
    data.orgId || 'org_default', 
    data.userId || 'system', 
    data.action, 
    data.entityType, 
    data.entityId, 
    JSON.stringify(data.metadata || {}), 
    data.ipAddress
  ]);
  return id;
}

export function getAuditLogs(orgId, limit = 100) {
  return all('SELECT * FROM audit_log WHERE org_id = ? ORDER BY timestamp DESC LIMIT ?', [orgId, limit]);
}
export function setSystemSetting(key, value) {
  run('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))', [key, JSON.stringify(value)]);
}

export function getSystemSetting(key, defaultValue = null) {
  const row = get('SELECT value FROM system_settings WHERE key = ?', [key]);
  if (!row) return defaultValue;
  try {
    return JSON.parse(row.value);
  } catch {
    return row.value;
  }
}

export function getAllSystemSettings() {
  const rows = all('SELECT * FROM system_settings');
  const settings = {};
  rows.forEach(r => {
    try { settings[r.key] = JSON.parse(r.value); } catch { settings[r.key] = r.value; }
  });
  return settings;
}

export default {
  initDatabase,
  getDb,
  createApiKey,
  validateApiKey,
  getAllApiKeys,
  revokeApiKey,
  logRequest,
  getUsageStats,
  getBudgetStatus,
  getProviderHealth,
  getProviderConfig,
  getAllProviderConfigs,
  saveProviderConfig,
  getOrganization,
  updateOrganizationPlan,
  getUserByEmail,
  getUserById,
  createUser,
  getRecentRequests,
  getCacheEntry,
  setCacheEntry,
  incrementCacheHit,
  getCacheStats,
  cleanExpiredCache,
  logAuditEvent,
  getAuditLogs,
  setSystemSetting,
  getSystemSetting,
  getAllSystemSettings,
};
