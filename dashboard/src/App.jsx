import React, { useState, useEffect, useCallback, useRef } from 'react';

// ─── API Helper ───
const API_BASE = '';
async function apiFetch(path, opts = {}) {
  const token = localStorage.getItem('nb_token');
  const headers = { 
    'Content-Type': 'application/json', 
    ...opts.headers 
  };
  
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    headers,
    ...opts,
  });

  if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/me')) {
    if (token) {
      localStorage.removeItem('nb_token');
      globalThis.location.reload();
    }
  }

  if (!res.ok) {
    const errorJson = await res.json().catch(() => ({}));
    throw new Error(errorJson.error || `API Error: ${res.status}`);
  }
  return res.json();
}

// ─── Format Helpers ───
function formatNumber(n) {
  if (n === null || n === undefined) return '0';
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(1) + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
  return Math.round(n).toLocaleString();
}

function formatCost(n) {
  if (n === null || n === undefined) return '$0.00';
  if (n < 0.01) return '$' + n.toFixed(6);
  if (n < 1) return '$' + n.toFixed(4);
  return '$' + n.toFixed(2);
}

function formatMs(ms) {
  if (!ms) return '0ms';
  if (ms < 1000) return Math.round(ms) + 'ms';
  return (ms / 1000).toFixed(1) + 's';
}

function timeAgo(ts) {
  if (!ts) return '';
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return Math.round(diff) + 's ago';
  if (diff < 3600) return Math.round(diff / 60) + 'm ago';
  if (diff < 86400) return Math.round(diff / 3600) + 'h ago';
  return Math.round(diff / 86400) + 'd ago';
}

const PROVIDER_COLORS = {
  openai: '#10b981',
  anthropic: '#f59e0b',
  google: '#6366f1',
  ollama: '#22d3ee',
  cache: '#8b5cf6',
  unknown: '#64748b',
};

const TIER_BADGES = {
  local: 'badge-cyan',
  budget: 'badge-slate',
  economy: 'badge-emerald',
  premium: 'badge-indigo',
  frontier: 'badge-rose',
};

// ══════════════════════════════════════════════════════════════
// MAIN APP
// ══════════════════════════════════════════════════════════════
export default function App() {
  const [user, setUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activePage, setActivePage] = useState('overview');
  const [metrics, setMetrics] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [requests, setRequests] = useState([]);
  const [providers, setProviders] = useState(null);
  const [cache, setCache] = useState(null);
  const [pricing, setPricing] = useState([]);
  const eventSourceRef = useRef(null);

  // ─── Auth Verification ───
  useEffect(() => {
    const token = localStorage.getItem('nb_token');
    if (!token) {
      setAuthChecking(false);
      return;
    }
    apiFetch('/auth/me')
      .then(data => setUser(data.user))
      .catch(() => localStorage.removeItem('nb_token'))
      .finally(() => setAuthChecking(false));
  }, []);

  // ─── Data Fetching ───
  const fetchAll = useCallback(async () => {
    // Only set main loading true if it's the very first load
    // const isInitial = !metrics && !analytics;

    try {
      const results = await Promise.allSettled([
        apiFetch('/api/metrics'),
        apiFetch('/api/analytics?days=7'),
        apiFetch('/api/requests?limit=50'),
        apiFetch('/api/providers'),
        apiFetch('/api/cache'),
        apiFetch('/api/pricing'),
        apiFetch('/api/rate-limits'),
      ]);

      const [m, a, r, p, c, pr, rl] = results;

      if (m.status === 'fulfilled') setMetrics(m.value);
      if (a.status === 'fulfilled') setAnalytics(a.value);
      if (r.status === 'fulfilled') setRequests(r.value.requests || []);
      if (p.status === 'fulfilled') setProviders(p.value);
      if (c.status === 'fulfilled') setCache(c.value);
      if (pr.status === 'fulfilled') setPricing(pr.value.models || []);
      if (rl.status === 'fulfilled') {
        // Rate limits data fetched but not currently used in UI
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [metrics, analytics]);

  // ─── SSE Real-Time Connection ───
  useEffect(() => {
    if (!user) return; // Prevent background fetches from triggering 401 reloads when unauthenticated

    fetchAll();
    const interval = setInterval(fetchAll, 8000);

    // SSE connection
    try {
      const token = localStorage.getItem('nb_token');
      const es = new EventSource(`${API_BASE}/api/metrics/stream?token=${token}`);
      eventSourceRef.current = es;
      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'snapshot') {
            setMetrics(data);
          }
        } catch { /* ignore */ }
      };
      es.onerror = () => { /* reconnects automatically */ };
    } catch { /* SSE not available */ }

    return () => {
      clearInterval(interval);
      eventSourceRef.current?.close();
    };
  }, [fetchAll, user]);

  const navItems = [
    { id: 'overview', icon: '📊', label: 'Overview', section: 'Dashboards' },
    { id: 'analytics', icon: '📈', label: 'Analytics', section: 'Dashboards' },
    { id: 'playground', icon: '🎮', label: 'Playground', section: 'Operations' },
    { id: 'requests', icon: '📋', label: 'Request Log', section: 'Operations' },
    { id: 'providers', icon: '🔌', label: 'Providers', section: 'Operations' },
    { id: 'routing', icon: '🧭', label: 'Routing', section: 'Operations' },
    { id: 'cache', icon: '⚡', label: 'Cache', section: 'Optimization' },
    { id: 'pricing', icon: '💰', label: 'Model Pricing', section: 'Optimization' },
    { id: 'security', icon: '🛡️', label: 'Security', section: 'Governance' },
    { id: 'keys', icon: '🔑', label: 'API Keys', section: 'Governance' },
    { id: 'billing', icon: '💳', label: 'Subscription', section: 'Governance' },
    { id: 'audit', icon: '📋', label: 'Audit Log', section: 'Governance' },
    { id: 'settings', icon: '⚙️', label: 'General Settings', section: 'Governance' },
  ];

  const sections = [...new Set(navItems.map(n => n.section))];

  const logout = () => {
    localStorage.removeItem('nb_token');
    globalThis.location.reload();
  };

  if (authChecking) return <div className="app-loader">Initializing Security Layer...</div>;
  if (!user) return <LoginPage onLogin={(userData, token) => {
    localStorage.setItem('nb_token', token);
    setUser(userData);
  }} />;

  return (
    <div className="app-layout">
      {/* ─── Sidebar ─── */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">⚡</div>
          <div>
            <h1>NexusBroker</h1>
            <span>AI API Broker</span>
          </div>
        </div>

        {sections.map(section => (
          <div key={section} className="nav-section">
            <div className="nav-section-title">{section}</div>
            {navItems.filter(n => n.section === section).map(item => (
              <div
                key={item.id}
                className={`nav-item ${activePage === item.id ? 'active' : ''}`}
                onClick={() => setActivePage(item.id)}
              >
                <span className="nav-item-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.id === 'requests' && requests.length > 0 && (
                  <span className="nav-badge">{requests.length}</span>
                )}
              </div>
            ))}
          </div>
        ))}

          <div className="sidebar-footer">
            <div style={{ padding: '0 0.5rem 1rem 0.5rem' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: 8 }}>Authenticated as</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-glass)', padding: 8, borderRadius: 8 }}>
                <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'var(--accent-indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>👤</div>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.8rem' }}>{user.email}</div>
              </div>
              <button onClick={logout} className="btn-logout" style={{ width: '100%', marginTop: 8, background: 'transparent', border: '1px solid var(--border-primary)', color: 'var(--text-secondary)', padding: '6px', borderRadius: 6, cursor: 'pointer', fontSize: '0.8rem' }}>Logout</button>
            </div>
            <div className="live-indicator">
            <span className="live-dot" />
            Live Connected
          </div>
          <div className="sidebar-version" style={{ marginTop: 8 }}>
            NexusBroker v1.0.0
          </div>
          <div className="sidebar-footer-text" style={{ marginTop: 4 }}>
            Uptime: {metrics?.uptimeFormatted || '—'}
          </div>
        </div>
      </aside>

      {/* ─── Main Content ─── */}
      <main className="main-content">
        {activePage === 'overview' && <OverviewPage metrics={metrics} analytics={analytics} cache={cache} providers={providers} />}
        {activePage === 'analytics' && <AnalyticsPage analytics={analytics} />}
        {activePage === 'playground' && <PlaygroundPage pricing={pricing} />}
        {activePage === 'requests' && <RequestLogPage requests={requests} />}
        {activePage === 'providers' && <ProvidersPage providers={providers} />}
        {activePage === 'routing' && <RoutingPage analytics={analytics} />}
        {activePage === 'cache' && <CachePage cache={cache} metrics={metrics} />}
        {activePage === 'pricing' && <PricingPage pricing={pricing} />}
        {activePage === 'security' && <SecurityPage metrics={metrics} />}
        {activePage === 'keys' && <KeysPage />}
        {activePage === 'billing' && <BillingPage />}
        {activePage === 'audit' && <AuditLogPage />}
        {activePage === 'settings' && <SettingsPage />}
      </main>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// OVERVIEW PAGE
// ══════════════════════════════════════════════════════════════
function OverviewPage({ metrics, analytics, cache, providers }) {
  const counters = metrics?.counters || {};
  const summary = analytics?.summary || {};
  const cacheHitRate = metrics?.cache?.hitRate || '0%';
  const savings = metrics?.savings || {};

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Command Center</h2>
          <p className="page-subtitle">Real-time AI infrastructure monitoring and cost intelligence</p>
        </div>
        <div className="live-indicator">
          <span className="live-dot" />
          Live
        </div>
      </div>

      {/* Stats Grid */}
      <div className="stats-grid">
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">📡</div>
          <div className="stat-label" title="Total API calls processed by the gateway">Total Requests</div>
          <div className="stat-value">
            {metrics ? formatNumber(counters.totalRequests || summary.total_requests) : <div className="skeleton skeleton-text" />}
          </div>
          <div className="stat-sub">
            {metrics ? `${metrics?.throughput?.current || 0} req/s` : <div className="skeleton skeleton-text" style={{ width: '50%' }} />}
          </div>
        </div>

        <div className="stat-card animate-slide-up">
          <div className="stat-icon">🪙</div>
          <div className="stat-label" title="Aggregated input and output tokens across all models">Tokens Processed</div>
          <div className="stat-value">
            {metrics ? formatNumber(counters.totalTokens || summary.total_tokens) : <div className="skeleton skeleton-text" />}
          </div>
          <div className="stat-sub">
             {metrics ? `In: ${formatNumber(counters.totalInputTokens)} / Out: ${formatNumber(counters.totalOutputTokens)}` : <div className="skeleton skeleton-text" style={{ width: '70%' }} />}
          </div>
        </div>

        <div className="stat-card animate-slide-up">
          <div className="stat-icon">💵</div>
          <div className="stat-label" title="Accrued cost for current billing period (7-day window)">Total Cost</div>
          <div className="stat-value">
            {metrics ? formatCost(counters.totalCostUsd || summary.total_cost_usd) : <div className="skeleton skeleton-text" />}
          </div>
          <div className="stat-sub">{metrics ? '7-day rolling spend' : <div className="skeleton skeleton-text" style={{ width: '40%' }} />}</div>
        </div>

        <div className="stat-card savings-highlight animate-slide-up">
          <div className="stat-icon">💎</div>
          <div className="stat-label" title="Accumulated savings from Cache hits, Adaptive Routing, and Prompt Compression">Total Savings</div>
          <div className="stat-value">
            {metrics ? formatCost(parseFloat(savings.total || 0)) : <div className="skeleton skeleton-text" />}
          </div>
          <div className="stat-sub">{metrics ? 'Cache + Routing + Compression' : <div className="skeleton skeleton-text" style={{ width: '80%' }} />}</div>
        </div>

        <div className="stat-card animate-slide-up">
          <div className="stat-icon">⚡</div>
          <div className="stat-label" title="Global efficacy rate across Hybrid Semantic and Exact match layers">Cache Hit Rate</div>
          <div className="stat-value">
             {metrics ? cacheHitRate : <div className="skeleton skeleton-text" />}
          </div>
          <div className="stat-sub">{metrics ? 'Optimized Layer 1+2' : <div className="skeleton skeleton-text" style={{ width: '50%' }} />}</div>
        </div>

        <div className="stat-card animate-slide-up">
          <div className="stat-icon">⏱️</div>
          <div className="stat-label">Avg Latency</div>
          <div className="stat-value">{formatMs(metrics?.latency?.avg || summary.avg_latency_ms)}</div>
          <div className="stat-sub">p95: {formatMs(metrics?.latency?.p95)}</div>
        </div>
      </div>

      {/* Charts */}
      <div className="charts-grid">
        <div className="chart-card">
          <div className="card-header">
            <span className="card-title">Cost by Model</span>
          </div>
          <ModelCostChart data={analytics?.byModel || []} />
        </div>

        <div className="chart-card">
          <div className="card-header">
            <span className="card-title">Routing Breakdown</span>
          </div>
          <RoutingDonut data={counters.routingDecisions || {}} />
        </div>

        <div className="chart-card full-width">
          <div className="card-header">
            <span className="card-title">Daily Usage (7 Days)</span>
          </div>
          <DailyUsageChart data={analytics?.byDay || []} />
        </div>
      </div>

      {/* Provider Health */}
      <div className="card" style={{ marginBottom: 'var(--space-xl)' }}>
        <div className="card-header">
          <span className="card-title">Provider Health</span>
        </div>
        <div className="providers-grid">
          {providers?.health?.map(p => (
            <div key={p.provider} className="provider-card">
              <div className="provider-header">
                <span className={`status-dot ${p.status}`} />
                <span className="provider-name" style={{ textTransform: 'capitalize' }}>{p.provider}</span>
              </div>
              <div className="provider-stat">
                <span>Requests</span>
                <span className="provider-stat-value">{formatNumber(p.total_requests)}</span>
              </div>
              <div className="provider-stat">
                <span>Error Rate</span>
                <span className="provider-stat-value">{((p.error_rate || 0) * 100).toFixed(1)}%</span>
              </div>
              <div className="provider-stat">
                <span>Avg Latency</span>
                <span className="provider-stat-value">{formatMs(p.avg_latency_ms)}</span>
              </div>
            </div>
          ))}
          {(!providers?.health || providers.health.length === 0) && (
            <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
              <div className="empty-state-icon">🔌</div>
              <p className="empty-state-text">No provider data yet. Send your first request to see health metrics.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ANALYTICS PAGE
// ══════════════════════════════════════════════════════════════
function AnalyticsPage({ analytics }) {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(analytics);

  useEffect(() => {
    apiFetch(`/api/analytics?days=${days}`).then(setData).catch(() => {});
  }, [days]);

  const summary = data?.summary || {};

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Cost Analytics</h2>
          <p className="page-subtitle">Detailed cost breakdown and usage intelligence</p>
        </div>
        <div className="tabs" style={{ width: 'auto' }}>
          {[1, 7, 14, 30].map(d => (
            <button key={d} className={`tab ${days === d ? 'active' : ''}`} onClick={() => setDays(d)}>
              {d}D
            </button>
          ))}
        </div>
      </div>

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat-card animate-slide-up">
          <div className="stat-label">Total Spend</div>
          <div className="stat-value">{data ? formatCost(summary.total_cost_usd) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-label">Total Requests</div>
          <div className="stat-value">{data ? formatNumber(summary.total_requests) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-label">Tokens Processed</div>
          <div className="stat-value">{data ? formatNumber(summary.total_tokens) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-label">Avg Compression</div>
          <div className="stat-value">{data ? ((summary.avg_compression_ratio || 1) * 100).toFixed(0) + '%' : <div className="skeleton skeleton-text" />}</div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="chart-card full-width">
          <div className="card-header">
            <span className="card-title">Cost Over Time</span>
          </div>
          <DailyUsageChart data={data?.byDay || []} />
        </div>

        <div className="chart-card">
          <div className="card-header">
            <span className="card-title">Cost by Model</span>
          </div>
          <ModelCostChart data={data?.byModel || []} />
        </div>

        <div className="chart-card">
          <div className="card-header">
            <span className="card-title">By Routing Strategy</span>
          </div>
          {data?.byStrategy?.length > 0 ? (
            <div style={{ padding: 'var(--space-md) 0' }}>
              {data.byStrategy.map(s => (
                <div key={s.routing_strategy} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-primary)' }}>
                  <span style={{ fontSize: '0.85rem' }}>
                    <span className={`badge ${s.routing_strategy === 'direct' ? 'badge-slate' : s.routing_strategy === 'cost-aware' ? 'badge-emerald' : 'badge-indigo'}`}>
                      {s.routing_strategy}
                    </span>
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                    {formatNumber(s.requests)} req · {formatCost(s.cost_usd)} · {formatMs(s.avg_latency_ms)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state"><p className="empty-state-text">No routing data yet</p></div>
          )}
        </div>
      </div>

      {/* Model Breakdown Table */}
      <div className="card">
        <div className="card-header">
          <span className="card-title">Detailed Model Breakdown</span>
        </div>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Provider</th>
                <th>Requests</th>
                <th>Tokens</th>
                <th>Cost</th>
                <th>Avg Latency</th>
                <th>Cost/Request</th>
              </tr>
            </thead>
            <tbody>
              {(data?.byModel || []).map((m, i) => (
                <tr key={i}>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{m.model}</td>
                  <td><span className="badge badge-indigo">{m.provider}</span></td>
                  <td>{formatNumber(m.requests)}</td>
                  <td>{formatNumber(m.tokens)}</td>
                  <td style={{ color: 'var(--accent-amber)' }}>{formatCost(m.cost_usd)}</td>
                  <td>{formatMs(m.avg_latency_ms)}</td>
                  <td>{formatCost(m.requests > 0 ? m.cost_usd / m.requests : 0)}</td>
                </tr>
              ))}
              {(!data?.byModel || data.byModel.length === 0) && (
                <tr><td colSpan="7" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '32px' }}>No model data yet</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// REQUEST LOG PAGE
// ══════════════════════════════════════════════════════════════
function RequestLogPage({ requests }) {
  const [search, setSearch] = useState('');
  
  const filtered = requests.filter(r => 
    r.model.toLowerCase().includes(search.toLowerCase()) ||
    r.provider.toLowerCase().includes(search.toLowerCase()) ||
    r.routing_strategy?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Request Log</h2>
          <p className="page-subtitle">Real-time audit trail of all proxy requests</p>
        </div>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <input 
            type="text" 
            placeholder="Search by model, provider..."
            className="form-input"
            style={{ width: 250, padding: '8px 12px', background: 'var(--bg-glass)', borderRadius: 8, border: '1px solid var(--border-primary)', color: '#fff' }}
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <span className="badge badge-indigo">{filtered.length} visible</span>
        </div>
      </div>

      <div className="card">
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Model</th>
                <th>Provider</th>
                <th>Strategy</th>
                <th>Input</th>
                <th>Output</th>
                <th>Cost</th>
                <th>Latency</th>
                <th>Cache</th>
                <th>PII</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r, i) => (
                <tr key={r.id || i}>
                  <td style={{ color: 'var(--text-secondary)' }}>{timeAgo(r.timestamp)}</td>
                  <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{r.model}</td>
                  <td>
                    <span className="badge" style={{ background: `${PROVIDER_COLORS[r.provider] || '#64748b'}22`, color: PROVIDER_COLORS[r.provider] || '#94a3b8' }}>
                      {r.provider}
                    </span>
                  </td>
                  <td><span className="badge badge-slate" title={r.intelligence_reasoning}>{r.routing_strategy}</span></td>
                  <td>{formatNumber(r.input_tokens)}</td>
                  <td>{formatNumber(r.output_tokens)}</td>
                  <td style={{ color: 'var(--accent-amber)' }}>{formatCost(r.total_cost_usd)}</td>
                  <td>{formatMs(r.latency_ms)}</td>
                  <td>{r.cache_hit ? <span className="badge badge-emerald">HIT</span> : <span className="badge badge-slate">MISS</span>}</td>
                  <td>{r.pii_detected ? <span className="badge badge-rose">YES</span> : '—'}</td>
                  <td>
                    <span className={`badge ${r.status_code < 300 ? 'badge-emerald' : r.status_code < 500 ? 'badge-amber' : 'badge-rose'}`}>
                      {r.status_code}
                    </span>
                  </td>
                </tr>
              ))}
              {requests.length === 0 && (
                <tr><td colSpan="11" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '48px' }}>
                  <div className="empty-state-icon">📋</div>
                  No requests logged yet. Send a request to /v1/chat/completions to get started.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// PROVIDERS PAGE
// ══════════════════════════════════════════════════════════════
function ProvidersPage({ providers }) {
  const [checking, setChecking] = useState(false);
  const [configs, setConfigs] = useState([]);
  const [editing, setEditing] = useState(null);
  const [editForm, setEditForm] = useState({ apiKey: '', baseUrl: '', enabled: 1 });

  useEffect(() => {
    fetchConfigs();
  }, []);

  const fetchConfigs = async () => {
    try {
      const { configs } = await apiFetch('/admin/providers/config');
      setConfigs(configs || []);
    } catch { /* ignore */ }
  };

  const runHealthCheck = async () => {
    setChecking(true);
    try {
      await apiFetch('/admin/providers/healthcheck', {
        method: 'POST',
      });
    } catch { /* ignore */ }
    setChecking(false);
  };

  const saveConfig = async (provider) => {
    try {
      await apiFetch(`/admin/providers/config/${provider}`, {
        method: 'POST',
        body: JSON.stringify(editForm),
      });
      setEditing(null);
      fetchConfigs();
    } catch (e) {
      alert("Error saving: " + e.message);
    }
  };

  const availableProviders = [
    { id: 'openai', name: 'OpenAI', defaultBase: 'https://api.openai.com/v1', models: 'GPT-4o, o3-mini' },
    { id: 'anthropic', name: 'Anthropic', defaultBase: 'https://api.anthropic.com/v1', models: 'Claude 3.5 Sonnet' },
    { id: 'google', name: 'Google', defaultBase: 'https://generativelanguage.googleapis.com', models: 'Gemini 1.5 Pro, 2.0 Flash' },
    { id: 'groq', name: 'Groq', defaultBase: 'https://api.groq.com/openai/v1', models: 'Llama 3, Mixtral' },
    { id: 'mistral', name: 'Mistral', defaultBase: 'https://api.mistral.ai/v1', models: 'Mistral Large' },
    { id: 'ollama', name: 'Ollama', defaultBase: 'http://localhost:11434', models: 'Local/Custom Models' },
  ];

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Provider Management</h2>
          <p className="page-subtitle">Configure API keys, manage dynamically, and monitor health</p>
        </div>
        <button className="btn btn-primary" onClick={runHealthCheck} disabled={checking}>
          {checking ? '⏳ Checking...' : '🔍 Run Health Check'}
        </button>
      </div>

      <div className="providers-grid" style={{ marginBottom: 'var(--space-xl)' }}>
        {providers?.health?.map(p => (
          <div key={p.provider} className="provider-card" style={{ padding: 'var(--space-lg)' }}>
            <div className="provider-header">
              <span className={`status-dot ${p.status}`} />
              <span className="provider-name" style={{ textTransform: 'capitalize', fontSize: '1.1rem' }}>{p.provider}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: 'var(--space-md)' }}>
              <div className="provider-stat">
                <span>Total Requests</span>
                <span className="provider-stat-value">{formatNumber(p.total_requests)}</span>
              </div>
              <div className="provider-stat">
                <span>Error Rate</span>
                <span className="provider-stat-value">{((p.error_rate || 0) * 100).toFixed(2)}%</span>
              </div>
              <div className="provider-stat">
                <span>Avg Latency</span>
                <span className="provider-stat-value">{formatMs(p.avg_latency_ms)}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Live API Configuration</span>
        </div>
        <div style={{ display: 'grid', gap: 'var(--space-md)', padding: '16px 0' }}>
          {availableProviders.map(p => {
            const dbConf = configs.find(c => c.provider === p.id) || {};
            const isEditing = editing === p.id;
            const isEnvActive = providers?.configured?.find(c => c.name === p.id)?.status; 
            
            return (
              <div key={p.id} style={{ padding: 'var(--space-md)', borderRadius: 'var(--border-radius-sm)', background: 'var(--bg-glass)', border: '1px solid var(--border-primary)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: isEditing ? '16px' : 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span className={`status-dot ${isEnvActive ? 'healthy' : 'unknown'}`} />
                    <span style={{ fontWeight: 600, fontSize: '1.05rem' }}>{p.name}</span>
                    {!isEditing && <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)' }}>{p.models}</span>}
                  </div>
                  {!isEditing ? (
                    <button className="btn btn-sm" onClick={() => {
                      setEditing(p.id);
                      setEditForm({ apiKey: dbConf.api_key || '', baseUrl: dbConf.base_url || p.defaultBase, enabled: dbConf.enabled !== 0 ? 1 : 0 });
                    }}>Configure</button>
                  ) : (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button className="btn btn-sm" onClick={() => setEditing(null)}>Cancel</button>
                      <button className="btn btn-sm btn-primary" onClick={() => saveConfig(p.id)}>Save Hot-Swap</button>
                    </div>
                  )}
                </div>

                {isEditing && (
                  <div style={{ display: 'grid', gap: '12px', marginTop: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.75rem', marginBottom: '4px', color: 'var(--text-secondary)' }}>API Key</label>
                      <input 
                        type="password" 
                        value={editForm.apiKey} 
                        onChange={e => setEditForm({...editForm, apiKey: e.target.value})}
                        style={{ width: '100%', padding: '8px', borderRadius: '4px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                        placeholder={`e.g. sk-...`}
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.75rem', marginBottom: '4px', color: 'var(--text-secondary)' }}>Base URL</label>
                      <input 
                        type="text" 
                        value={editForm.baseUrl} 
                        onChange={e => setEditForm({...editForm, baseUrl: e.target.value})}
                        style={{ width: '100%', padding: '8px', borderRadius: '4px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ROUTING PAGE
// ══════════════════════════════════════════════════════════════
function RoutingPage({ analytics }) {
  const strategies = [
    { name: 'Direct', id: 'direct', desc: 'Use the exact model specified in the request', icon: '➡️', header: 'X-Routing-Strategy: direct' },
    { name: 'Cost-Aware', id: 'cost-aware', desc: 'Classify intent and route to cheapest capable model', icon: '💰', header: 'X-Routing-Strategy: cost-aware' },
    { name: 'Semantic', id: 'semantic', desc: 'Route by semantic intent classification', icon: '🧠', header: 'X-Routing-Strategy: semantic' },
    { name: 'Cascading', id: 'cascading', desc: 'Start cheap, escalate on validation failure', icon: '🪜', header: 'X-Routing-Strategy: cascading' },
    { name: 'Load-Balanced', id: 'load-balanced', desc: 'Round-robin across healthy providers', icon: '⚖️', header: 'X-Routing-Strategy: load-balanced' },
  ];

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Intelligent Routing</h2>
          <p className="page-subtitle">Configure and monitor AI model routing strategies</p>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 'var(--space-md)', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', marginBottom: 'var(--space-xl)' }}>
        {strategies.map(s => (
          <div key={s.id} className="card" style={{ cursor: 'default' }}>
            <div style={{ fontSize: '2rem', marginBottom: 'var(--space-sm)' }}>{s.icon}</div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: 'var(--space-xs)' }}>{s.name}</h3>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 'var(--space-md)', lineHeight: 1.5 }}>{s.desc}</p>
            <code style={{ fontSize: '0.65rem', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)', background: 'var(--bg-glass)', padding: '4px 8px', borderRadius: '4px', display: 'block' }}>
              {s.header}
            </code>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Intent Classification Categories</span>
        </div>
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr><th>Intent</th><th>Target Tier</th><th>Description</th><th>Example Patterns</th></tr>
            </thead>
            <tbody>
              {[
                { intent: 'simple_qa', tier: 'economy', desc: 'Simple factual questions', patterns: 'what, who, when, where' },
                { intent: 'classification', tier: 'budget', desc: 'Classification and labeling', patterns: 'classify, categorize, sentiment' },
                { intent: 'summarization', tier: 'economy', desc: 'Text summarization', patterns: 'summarize, tldr, brief' },
                { intent: 'code_generation', tier: 'premium', desc: 'Code generation and debugging', patterns: 'write code, implement, debug' },
                { intent: 'creative_writing', tier: 'premium', desc: 'Creative content generation', patterns: 'write story, poem, essay' },
                { intent: 'reasoning', tier: 'frontier', desc: 'Complex reasoning and analysis', patterns: 'explain why, analyze, prove' },
                { intent: 'data_extraction', tier: 'economy', desc: 'Structured data extraction', patterns: 'extract, parse, json' },
                { intent: 'conversation', tier: 'budget', desc: 'Casual conversation', patterns: 'hello, hi, thanks' },
              ].map(r => (
                <tr key={r.intent}>
                  <td style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{r.intent}</td>
                  <td><span className={`badge ${TIER_BADGES[r.tier]}`}>{r.tier}</span></td>
                  <td style={{ fontFamily: 'var(--font-sans)' }}>{r.desc}</td>
                  <td style={{ color: 'var(--text-tertiary)' }}>{r.patterns}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// CACHE PAGE
// ══════════════════════════════════════════════════════════════
function CachePage({ cache, metrics }) {
  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Multi-Tiered Cache</h2>
          <p className="page-subtitle">Exact-match and semantic similarity caching performance</p>
        </div>
      </div>

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="stat-card savings-highlight animate-slide-up">
          <div className="stat-icon">⚡</div>
          <div className="stat-label">Combined Hit Rate</div>
          <div className="stat-value">{metrics ? metrics?.cache?.hitRate || '0%' : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">🎯</div>
          <div className="stat-label">Cache Hits</div>
          <div className="stat-value">{metrics ? formatNumber(metrics?.cache?.hits) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">💸</div>
          <div className="stat-label">Cost Saved By Cache</div>
          <div className="stat-value">{metrics ? formatCost(parseFloat(metrics?.savings?.bySource?.caching || 0)) : <div className="skeleton skeleton-text" />}</div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="card">
          <div className="card-header">
            <span className="card-title">Layer 1: Exact Match (LRU)</span>
            <span className="badge badge-cyan">Sub-ms</span>
          </div>
          <div style={{ padding: 'var(--space-md) 0' }}>
            <div className="provider-stat"><span>Entries</span><span className="provider-stat-value">{cache?.exact?.size || 0} / {cache?.exact?.maxSize || 0}</span></div>
            <div className="provider-stat"><span>Hits</span><span className="provider-stat-value">{cache?.exact?.hits || 0}</span></div>
            <div className="provider-stat"><span>Misses</span><span className="provider-stat-value">{cache?.exact?.misses || 0}</span></div>
            <div className="provider-stat"><span>Hit Rate</span><span className="provider-stat-value">{cache?.exact?.hitRate || '0%'}</span></div>
            <div className="gauge-container" style={{ marginTop: 'var(--space-md)' }}>
              <div className="gauge-bar">
                <div className="gauge-fill safe" style={{ width: `${(cache?.exact?.size || 0) / Math.max(cache?.exact?.maxSize || 1, 1) * 100}%` }} />
              </div>
              <div className="gauge-labels"><span>0</span><span>Capacity: {cache?.exact?.maxSize || 0}</span></div>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Layer 2: Semantic Similarity</span>
            <span className="badge badge-violet">Vector</span>
          </div>
          <div style={{ padding: 'var(--space-md) 0' }}>
            <div className="provider-stat"><span>Entries</span><span className="provider-stat-value">{cache?.semantic?.totalEntries || 0}</span></div>
            <div className="provider-stat"><span>Active</span><span className="provider-stat-value">{cache?.semantic?.activeEntries || 0}</span></div>
            <div className="provider-stat"><span>Hits</span><span className="provider-stat-value">{cache?.semantic?.hits || 0}</span></div>
            <div className="provider-stat"><span>Hit Rate</span><span className="provider-stat-value">{cache?.semantic?.hitRate || '0%'}</span></div>
            <div className="provider-stat"><span>Threshold</span><span className="provider-stat-value">{cache?.semantic?.threshold || 0.88}</span></div>
            <div className="gauge-container" style={{ marginTop: 'var(--space-md)' }}>
              <div className="gauge-bar">
                <div className="gauge-fill safe" style={{ width: `${(cache?.semantic?.totalEntries || 0) / Math.max(cache?.semantic?.maxSize || 1, 1) * 100}%` }} />
              </div>
              <div className="gauge-labels"><span>0</span><span>Max: {cache?.semantic?.maxSize || 0}</span></div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Cache Architecture</span>
        </div>
        <div style={{ padding: 'var(--space-md)', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 2, background: 'var(--bg-glass)', borderRadius: 'var(--border-radius-md)' }}>
          <div>Request → <span style={{ color: 'var(--accent-cyan)' }}>Layer 1: Exact Match</span> (LRU, O(1) lookup)</div>
          <div style={{ paddingLeft: '2rem' }}>↓ miss</div>
          <div>        → <span style={{ color: 'var(--accent-violet)' }}>Layer 2: Semantic Cache</span> (Cosine similarity, threshold: {cache?.semantic?.threshold || 0.88})</div>
          <div style={{ paddingLeft: '2rem' }}>↓ miss</div>
          <div>        → <span style={{ color: 'var(--accent-amber)' }}>Provider API</span> (with prefix caching leverage)</div>
          <div style={{ paddingLeft: '2rem' }}>↓ response</div>
          <div>        → <span style={{ color: 'var(--accent-emerald)' }}>Store in both cache layers</span> (partitioned by API key)</div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// PRICING PAGE
// ══════════════════════════════════════════════════════════════
function PricingPage({ pricing }) {
  const [filterProvider, setFilterProvider] = useState('all');
  const providers = [...new Set(pricing.map(p => p.provider))];
  const filtered = filterProvider === 'all' ? pricing : pricing.filter(p => p.provider === filterProvider);
  const sorted = [...filtered].sort((a, b) => (a.inputPer1M + a.outputPer1M) - (b.inputPer1M + b.outputPer1M));

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Model Pricing Matrix</h2>
          <p className="page-subtitle">Real-time pricing registry for all supported models</p>
        </div>
        <div className="tabs" style={{ width: 'auto' }}>
          <button className={`tab ${filterProvider === 'all' ? 'active' : ''}`} onClick={() => setFilterProvider('all')}>All</button>
          {providers.map(p => (
            <button key={p} className={`tab ${filterProvider === p ? 'active' : ''}`} onClick={() => setFilterProvider(p)} style={{ textTransform: 'capitalize' }}>
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Model</th>
                <th>Provider</th>
                <th>Tier</th>
                <th>Input $/1M</th>
                <th>Output $/1M</th>
                <th>Blended $/1M</th>
                <th>Context Window</th>
                <th>Cost Index</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((m, i) => {
                const blended = m.inputPer1M + m.outputPer1M;
                const maxBlended = Math.max(...sorted.map(s => s.inputPer1M + s.outputPer1M), 1);
                return (
                  <tr key={i}>
                    <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{m.modelId}</td>
                    <td>
                      <span className="badge" style={{ background: `${PROVIDER_COLORS[m.provider]}22`, color: PROVIDER_COLORS[m.provider] }}>
                        {m.provider}
                      </span>
                    </td>
                    <td><span className={`badge ${TIER_BADGES[m.tier]}`}>{m.tier}</span></td>
                    <td style={{ color: 'var(--accent-amber)' }}>${m.inputPer1M.toFixed(3)}</td>
                    <td style={{ color: 'var(--accent-rose)' }}>${m.outputPer1M.toFixed(3)}</td>
                    <td style={{ fontWeight: 700 }}>${blended.toFixed(3)}</td>
                    <td>{formatNumber(m.contextWindow)}</td>
                    <td style={{ width: 120 }}>
                      <div className="gauge-container">
                        <div className="gauge-bar">
                          <div className={`gauge-fill ${blended / maxBlended < 0.3 ? 'safe' : blended / maxBlended < 0.7 ? 'warning' : 'danger'}`}
                            style={{ width: `${Math.max((blended / maxBlended) * 100, 2)}%` }} />
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// SECURITY PAGE
// ══════════════════════════════════════════════════════════════
function SecurityPage({ metrics }) {
  const counters = metrics?.counters || {};

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Security & Governance</h2>
          <p className="page-subtitle">PII masking, rate limiting, and compliance monitoring</p>
        </div>
      </div>

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">🛡️</div>
          <div className="stat-label">PII Detections</div>
          <div className="stat-value">{metrics ? formatNumber(counters.piiDetections) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">⏳</div>
          <div className="stat-label">Rate Limit Hits</div>
          <div className="stat-value">{metrics ? formatNumber(counters.rateLimitHits) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">💳</div>
          <div className="stat-label">Budget Exceeded</div>
          <div className="stat-value">{metrics ? formatNumber(counters.budgetExceeded) : <div className="skeleton skeleton-text" />}</div>
        </div>
        <div className="stat-card animate-slide-up">
          <div className="stat-icon">🔐</div>
          <div className="stat-label">Compressed Requests</div>
          <div className="stat-value">{metrics ? formatNumber(counters.compressionEvents) : <div className="skeleton skeleton-text" />}</div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="card">
          <div className="card-header">
            <span className="card-title">PII Detection Engine</span>
            <span className="badge badge-emerald">Active</span>
          </div>
          <div style={{ padding: 'var(--space-md) 0' }}>
            {[
              { type: 'EMAIL', icon: '📧', desc: 'Email addresses', sensitivity: 'Medium' },
              { type: 'PHONE', icon: '📱', desc: 'Phone numbers', sensitivity: 'Medium' },
              { type: 'SSN', icon: '🆔', desc: 'Social Security Numbers', sensitivity: 'Critical' },
              { type: 'CREDIT_CARD', icon: '💳', desc: 'Credit card numbers', sensitivity: 'Critical' },
              { type: 'ADDRESS', icon: '🏠', desc: 'Street addresses', sensitivity: 'Medium' },
              { type: 'API_KEY', icon: '🔑', desc: 'API keys & secrets', sensitivity: 'High' },
              { type: 'MEDICAL_ID', icon: '🏥', desc: 'Medical record numbers', sensitivity: 'Critical' },
              { type: 'DOB', icon: '📅', desc: 'Dates of birth', sensitivity: 'High' },
            ].map(p => (
              <div key={p.type} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)', padding: '6px 0', borderBottom: '1px solid var(--border-primary)' }}>
                <span>{p.icon}</span>
                <code style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)', minWidth: 90 }}>{p.type}</code>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', flex: 1 }}>{p.desc}</span>
                <span className={`badge ${p.sensitivity === 'Critical' ? 'badge-rose' : p.sensitivity === 'High' ? 'badge-amber' : 'badge-indigo'}`}>
                  {p.sensitivity}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <span className="card-title">Masking Pipeline</span>
          </div>
          <div style={{ padding: 'var(--space-md)', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 2.2, background: 'var(--bg-glass)', borderRadius: 'var(--border-radius-md)' }}>
            <div><span style={{ color: 'var(--accent-cyan)' }}>1.</span> Scan request payload for PII patterns</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>2.</span> Calculate sensitivity score (0.0 — 1.0)</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>3.</span> If score {'>'} 0.8 → reroute to local model</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>4.</span> Replace PII with semantic tokens:</div>
            <div style={{ paddingLeft: '1.5rem', color: 'var(--accent-amber)' }}>"John Smith" → {'<PERSON_1>'}</div>
            <div style={{ paddingLeft: '1.5rem', color: 'var(--accent-amber)' }}>"4111-1111-1111-1111" → {'<CREDIT_CARD_1>'}</div>
            <div style={{ paddingLeft: '1.5rem', color: 'var(--accent-amber)' }}>"john@email.com" → {'<EMAIL_1>'}</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>5.</span> Send sanitized prompt to LLM provider</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>6.</span> Unmask tokens in response from vault</div>
            <div><span style={{ color: 'var(--accent-cyan)' }}>7.</span> Return original PII to end user only</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <span className="card-title">Prompt Compression</span>
          <span className="badge badge-violet">{counters.tokensSavedByCompression ? formatNumber(counters.tokensSavedByCompression) + ' tokens saved' : 'Active'}</span>
        </div>
        <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
          Edge-native prompt compression removes low-information tokens (stopwords, boilerplate, redundant phrases) 
          while preserving high-entropy terms (code, numbers, proper nouns). Achieves 2-5x compression ratios with 
          minimal accuracy loss. Compression triggers automatically when input exceeds the configured threshold.
        </p>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// API KEYS PAGE
// ══════════════════════════════════════════════════════════════
function KeysPage() {
  const [keys, setKeys] = useState([]);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyResult, setNewKeyResult] = useState(null);
  const [editingKey, setEditingKey] = useState(null);
  const [editKeyForm, setEditKeyForm] = useState({
    name: '',
    team: 'default',
    tier: 'standard',
    maxTokensPerMinute: 100000,
    maxDailyBudgetUsd: 50.0,
    maxMonthlyBudgetUsd: 1000.0,
    allowedModels: '*',
  });

  const loadKeys = async () => {
    try {
      const data = await apiFetch('/admin/keys');
      setKeys(data.keys || []);
    } catch (err) {
      console.error('Failed to load API keys', err);
    }
  };

  useEffect(() => {
    loadKeys();
  }, []);

  const createKey = async () => {
    setCreating(true);
    try {
      const result = await apiFetch('/admin/keys', {
        method: 'POST',
        body: JSON.stringify({ name: newKeyName || 'New Key' }),
      });
      setNewKeyResult(result.key);
      setNewKeyName('');
      loadKeys();
    } catch (err) {
      console.error(err);
      alert('Unable to create API key.');
    }
    setCreating(false);
  };

  const startEditingKey = (key) => {
    setEditingKey(key.id);
    setEditKeyForm({
      name: key.name || '',
      team: key.team || 'default',
      tier: key.tier || 'standard',
      maxTokensPerMinute: key.max_tokens_per_minute || 100000,
      maxDailyBudgetUsd: key.max_daily_budget_usd || 50.0,
      maxMonthlyBudgetUsd: key.max_monthly_budget_usd || 1000.0,
      allowedModels: key.allowed_models || '*',
    });
  };

  const cancelEdit = () => {
    setEditingKey(null);
  };

  const saveKeyUpdate = async (id) => {
    try {
      await apiFetch(`/admin/keys/${id}`, {
        method: 'PUT',
        body: JSON.stringify(editKeyForm),
      });
      setEditingKey(null);
      loadKeys();
    } catch (err) {
      console.error(err);
      alert('Unable to update API key.');
    }
  };

  const deleteKey = async (id) => {
    const confirmed = window.confirm('Revoke this API key? This action cannot be undone.');
    if (!confirmed) return;
    try {
      await apiFetch(`/admin/keys/${id}`, {
        method: 'DELETE',
      });
      if (editingKey === id) setEditingKey(null);
      loadKeys();
    } catch (err) {
      console.error(err);
      alert('Unable to revoke API key.');
    }
  };

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Virtual API Keys</h2>
          <p className="page-subtitle">Manage scoped API keys with budget limits and team assignments</p>
        </div>
        <button className="btn btn-primary" onClick={() => setNewKeyResult(null)} style={{ display: newKeyResult ? 'block' : 'none' }}>
          Dismiss
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))', gap: 'var(--space-lg)', marginBottom: 'var(--space-lg)' }}>
        {/* Create Key Form */}
        <div className="card">
          <div className="card-header"><span className="card-title">Create New Key</span></div>
          <div style={{ display: 'flex', gap: 'var(--space-md)', alignItems: 'center', marginTop: 8 }}>
            <input
              type="text"
              placeholder="Key name..."
              value={newKeyName}
              onChange={e => setNewKeyName(e.target.value)}
              className="form-input"
              style={{ flex: 1, padding: '8px 12px', background: 'var(--bg-glass)', border: '1px solid var(--border-primary)', borderRadius: 4, color: '#fff' }}
            />
            <button className="btn btn-primary" onClick={createKey} disabled={creating}>
              {creating ? '⏳' : '+ Create'}
            </button>
          </div>
          {newKeyResult && (
            <div style={{ marginTop: 16, padding: 12, background: 'rgba(16, 185, 129, 0.1)', borderRadius: 8, border: '1px solid var(--accent-emerald)' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--accent-emerald)', marginBottom: 4 }}>✓ Copy Key (shown once):</div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <code style={{ fontSize: '0.86rem', wordBreak: 'break-all', color: '#fff', flex: 1 }}>{newKeyResult.rawKey}</code>
                <button 
                  onClick={() => {
                    navigator.clipboard.writeText(newKeyResult.rawKey);
                    alert('Key copied to clipboard!');
                  }}
                  className="btn btn-primary btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Copy
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Connection Tooltip */}
        <div className="card shadow-glow" style={{ border: '1px solid var(--border-accent)' }}>
          <div className="card-header"><span className="card-title">🚀 Connect Everywhere</span></div>
          <div style={{ marginTop: 8 }}>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
              OpenAI Compatible. Use in Cursor, OpenWebUI, or any LLM-powered app.
            </p>
            <div style={{ padding: 12, background: 'var(--bg-primary)', borderRadius: 8, border: '1px solid var(--border-primary)' }}>
              <div style={{ fontSize: '0.65rem', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>Base URL</div>
              <code style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)' }}>{window.location.origin}/v1</code>
            </div>
          </div>
        </div>
      </div>

      {/* Keys Table */}
      <div className="card">
        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Team</th>
                <th>Daily Limit</th>
                <th>Monthly Limit</th>
                <th>TPM</th>
                <th>Created</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map(k => (
              editingKey === k.id ? (
                <tr key={k.id}>
                  <td>
                    <input
                      type="text"
                      value={editKeyForm.name}
                      onChange={e => setEditKeyForm({ ...editKeyForm, name: e.target.value })}
                      className="form-input"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                    />
                  </td>
                  <td>
                    <input
                      type="text"
                      value={editKeyForm.team}
                      onChange={e => setEditKeyForm({ ...editKeyForm, team: e.target.value })}
                      className="form-input"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      value={editKeyForm.maxDailyBudgetUsd}
                      onChange={e => setEditKeyForm({ ...editKeyForm, maxDailyBudgetUsd: parseFloat(e.target.value) || 0 })}
                      className="form-input"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      value={editKeyForm.maxMonthlyBudgetUsd}
                      onChange={e => setEditKeyForm({ ...editKeyForm, maxMonthlyBudgetUsd: parseFloat(e.target.value) || 0 })}
                      className="form-input"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      value={editKeyForm.maxTokensPerMinute}
                      onChange={e => setEditKeyForm({ ...editKeyForm, maxTokensPerMinute: parseInt(e.target.value, 10) || 0 })}
                      className="form-input"
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', color: '#fff' }}
                    />
                  </td>
                  <td style={{ color: 'var(--text-tertiary)' }}>{timeAgo(k.created_at)}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button className="btn btn-sm btn-primary" onClick={() => saveKeyUpdate(k.id)}>Save</button>
                      <button className="btn btn-sm" onClick={cancelEdit}>Cancel</button>
                    </div>
                  </td>
                  <td>
                    <button className="btn btn-sm btn-rose" onClick={() => deleteKey(k.id)}>Revoke</button>
                  </td>
                </tr>
              ) : (
                <tr key={k.id}>
                  <td style={{ fontWeight: 600, color: '#fff' }}>{k.name}</td>
                  <td><span className="badge badge-indigo">{k.team}</span></td>
                  <td>{formatCost(k.max_daily_budget_usd)}</td>
                  <td>{formatCost(k.max_monthly_budget_usd)}</td>
                  <td>{formatNumber(k.max_tokens_per_minute)}</td>
                  <td style={{ color: 'var(--text-tertiary)' }}>{timeAgo(k.created_at)}</td>
                  <td>
                    <span className={`badge ${k.revoked_at ? 'badge-rose' : 'badge-emerald'}`}>
                      {k.revoked_at ? 'Revoked' : 'Active'}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn btn-sm" onClick={() => startEditingKey(k)}>Edit</button>
                    <button className="btn btn-sm btn-rose" onClick={() => deleteKey(k.id)}>Delete</button>
                  </td>
                </tr>
              )
            ))}
            {keys.length === 0 && (
              <tr><td colSpan="8" style={{ textAlign: 'center', padding: 48, color: 'var(--text-tertiary)' }}>No keys generated.</td></tr>
            )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// CHART COMPONENTS
// ══════════════════════════════════════════════════════════════
function DailyUsageChart({ data }) {
  if (!data || data.length === 0) {
    return <div className="empty-state"><div className="empty-state-icon">📊</div><p className="empty-state-text">No daily data to display</p></div>;
  }

  const maxCost = Math.max(...data.map(d => d.cost_usd || 0), 0.001);
  const maxRequests = Math.max(...data.map(d => d.requests || 0), 1);

  return (
    <div className="bar-chart" style={{ height: 180 }}>
      {data.map((d, i) => {
        const costHeight = Math.max(((d.cost_usd || 0) / maxCost) * 100, 3);
        const day = d.day?.split('-').pop() || i;
        return (
          <div key={i} className="bar-group">
            <div className="bar-value">{formatCost(d.cost_usd)}</div>
            <div className="bar" style={{ height: `${costHeight}%` }} title={`${d.requests} requests · ${formatCost(d.cost_usd)}`} />
            <div className="bar-label">{day}</div>
          </div>
        );
      })}
    </div>
  );
}

function ModelCostChart({ data }) {
  if (!data || data.length === 0) {
    return <div className="empty-state"><p className="empty-state-text">No model data</p></div>;
  }

  const sorted = [...data].sort((a, b) => (b.cost_usd || 0) - (a.cost_usd || 0)).slice(0, 6);
  const maxCost = Math.max(...sorted.map(d => d.cost_usd || 0), 0.001);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: 'var(--space-md) 0' }}>
      {sorted.map((m, i) => {
        const pct = ((m.cost_usd || 0) / maxCost) * 100;
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-md)' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', minWidth: 120, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {m.model}
            </span>
            <div style={{ flex: 1, height: 8, background: 'rgba(255,255,255,0.05)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.max(pct, 2)}%`, background: `${PROVIDER_COLORS[m.provider] || '#6366f1'}`, borderRadius: 4, transition: 'width 0.5s ease' }} />
            </div>
            <span style={{ fontSize: '0.7rem', fontFamily: 'var(--font-mono)', color: 'var(--accent-amber)', minWidth: 60, textAlign: 'right' }}>
              {formatCost(m.cost_usd)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function RoutingDonut({ data }) {
  if (!data || Object.keys(data).length === 0) {
    return <div className="empty-state"><p className="empty-state-text">No routing data</p></div>;
  }

  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  const colors = ['#6366f1', '#10b981', '#f59e0b', '#22d3ee', '#f43f5e', '#8b5cf6'];

  let offset = 0;
  const segments = entries.map(([key, value], i) => {
    const pct = value / total;
    const seg = { key, value, pct, offset, color: colors[i % colors.length] };
    offset += pct;
    return seg;
  });

  return (
    <div className="donut-chart">
      <svg className="donut-svg" viewBox="0 0 42 42">
        {segments.map((s, i) => {
          const circumference = 2 * Math.PI * 15.91549;
          const dashArray = `${s.pct * circumference} ${circumference}`;
          const dashOffset = -(s.offset * circumference);
          return (
            <circle key={i} className="donut-segment" cx="21" cy="21" r="15.91549"
              fill="transparent" stroke={s.color} strokeWidth="5"
              strokeDasharray={dashArray} strokeDashoffset={dashOffset}
            />
          );
        })}
        <text className="donut-center" x="21" y="21" textAnchor="middle" dominantBaseline="central" style={{ fontSize: '6px' }}>
          {total}
        </text>
      </svg>
      <div className="donut-legend">
        {segments.map(s => (
          <div key={s.key} className="donut-legend-item">
            <div className="donut-legend-color" style={{ background: s.color }} />
            <span className="donut-legend-label">{s.key}</span>
            <span className="donut-legend-value">{(s.pct * 100).toFixed(0)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// PLAYGROUND PAGE
// ══════════════════════════════════════════════════════════════
function PlaygroundPage({ pricing }) {
  const [prompt, setPrompt] = useState('My name is john.doe@email.com and I need you to write a python script to scrape a website.');
  const [strategy, setStrategy] = useState('cost-aware');
  const [targetModel, setTargetModel] = useState('gpt-4o');
  const [response, setResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const runTest = async () => {
    setLoading(true);
    setResponse(null);
    setError(null);
    
    try {
      const start = Date.now();
      const payload = await apiFetch('/v1/chat/completions', {
        method: 'POST',
        headers: { 
          'X-Routing-Strategy': strategy
        },
        body: JSON.stringify({
          model: targetModel,
          messages: [{ role: 'user', content: prompt }]
        })
      });
      
      const latency = Date.now() - start;
      setResponse({ ...payload, _latency: latency });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const models = [...new Set(pricing?.map(p => p.modelId) || [])];

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Developer Playground</h2>
          <p className="page-subtitle">Test Intelligent Routing and PII Masking Live</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-lg)' }}>
        {/* Left Column - Input */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          <div className="card">
            <div className="card-header"><span className="card-title">Prompt Configuration</span></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Routing Strategy</label>
                <select 
                  value={strategy} 
                  onChange={e => setStrategy(e.target.value)}
                  style={{ width: '100%', padding: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', borderRadius: '4px', color: '#fff' }}
                >
                  <option value="direct">Direct (Bypass Routing)</option>
                  <option value="cost-aware">Cost-Aware (Intent Classify -{'>'} Cheapest)</option>
                  <option value="semantic">Semantic (Intent Classify -{'>'} Best)</option>
                  <option value="cascading">Cascading (Start Cheap -{'>'} Escalate)</option>
                  <option value="load-balanced">Load-Balanced (Round-Robin)</option>
                </select>
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Target Model (if Direct / Fallback)</label>
                <select 
                  value={targetModel} 
                  onChange={e => setTargetModel(e.target.value)}
                  style={{ width: '100%', padding: '8px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', borderRadius: '4px', color: '#fff' }}
                  disabled={strategy !== 'direct'}
                >
                  {models.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              
              <div>
                <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>System Message</label>
                <textarea 
                  value={prompt} 
                  onChange={e => setPrompt(e.target.value)}
                  rows={6}
                  style={{ width: '100%', padding: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', borderRadius: '4px', color: '#fff', resize: 'vertical' }}
                  placeholder="Enter your prompt here..."
                />
                <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginTop: '4px' }}>Try adding an email or credit card to test the PII Vault.</div>
              </div>
              
              <button 
                className="btn btn-primary" 
                onClick={runTest} 
                disabled={loading || !prompt.trim()}
                style={{ alignSelf: 'flex-start', padding: '10px 24px' }}
              >
                {loading ? 'Executing...' : 'Run Request'}
              </button>
            </div>
          </div>
        </div>

        {/* Right Column - Output */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-md)' }}>
          <div className="card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <div className="card-header"><span className="card-title">Proxy Execution Response</span></div>
            
            {error && <div style={{ color: 'var(--accent-rose)', padding: '16px', background: 'rgba(244, 63, 94, 0.1)', borderRadius: '4px' }}>{error}</div>}
            
            {!response && !error && !loading && (
              <div className="empty-state" style={{ flex: 1 }}>
                <p className="empty-state-text">Output will appear here</p>
              </div>
            )}
            
            {loading && (
              <div className="empty-state" style={{ flex: 1 }}>
                <div className="live-dot" style={{ width: 12, height: 12 }} />
              </div>
            )}
            
            {response && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', flex: 1 }}>
                {response.usage?.routing && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', padding: '16px', background: 'var(--bg-glass)', borderRadius: '8px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Selected Model</span>
                      <span style={{ fontWeight: 600, color: 'var(--accent-indigo)' }}>{response.usage.routing.model}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Intent Logic</span>
                      <span style={{ fontWeight: 600, color: 'var(--accent-emerald)' }}>{response.usage.routing.intent?.intent || 'None'}</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Wall Clock</span>
                      <span style={{ fontWeight: 600, color: 'var(--accent-amber)' }}>{response._latency}ms</span>
                    </div>
                  </div>
                )}
                
                {response.usage?.pii?.detected > 0 && (
                  <div style={{ padding: '8px 12px', background: 'rgba(234, 179, 8, 0.1)', borderLeft: '3px solid var(--accent-amber)', color: '#fff', fontSize: '0.85rem' }}>
                    <strong>⚠️ PII Masking Activated:</strong> {response.usage.pii.detected} fields vaulted before leaving edge.
                  </div>
                )}
                
                {response.usage?.cacheHit && (
                  <div style={{ padding: '8px 12px', background: 'rgba(16, 185, 129, 0.1)', borderLeft: '3px solid var(--accent-emerald)', color: '#fff', fontSize: '0.85rem' }}>
                    <strong>⚡ Cache Hit:</strong> Response served purely from {response.usage.cacheType} cache.
                  </div>
                )}

                <div style={{ flex: 1, minHeight: 0 }}>
                  <label style={{ display: 'block', marginBottom: '4px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>LLM Response (Decrypted)</label>
                  <pre style={{ 
                    margin: 0, padding: '16px', background: 'var(--bg-primary)', 
                    border: '1px solid var(--border-primary)', borderRadius: '4px', 
                    color: '#e2e8f0', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    fontFamily: 'var(--font-mono)', fontSize: '0.85rem', maxHeight: '300px', overflowY: 'auto'
                  }}>
                    {response.choices?.[0]?.message?.content || JSON.stringify(response)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// LOGIN PAGE
// ══════════════════════════════════════════════════════════════
function LoginPage({ onLogin }) {
  const [email, setEmail] = useState('admin@nexusbroker.corp');
  const [password, setPassword] = useState('nexus_admin_2026');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      onLogin(data.user, data.token);
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card animate-slide-up">
        <div className="login-logo">
          <div className="sidebar-logo-icon" style={{ width: 48, height: 48, fontSize: '1.5rem' }}>⚡</div>
          <h1 style={{ color: '#fff', fontSize: '1.8rem', margin: '16px 0 4px 0' }}>NexusBroker</h1>
          <p style={{ color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>Enterprise AI Gateway</p>
        </div>
        
        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group" style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 6 }}>Email Address</label>
            <input 
              type="email" 
              value={email} 
              onChange={e => setEmail(e.target.value)}
              required
              placeholder="name@company.com"
              style={{ width: '100%', padding: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', borderRadius: 6, color: '#fff' }}
            />
          </div>
          <div className="form-group" style={{ marginBottom: 24 }}>
            <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: 6 }}>Password</label>
            <input 
              type="password" 
              value={password} 
              onChange={e => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              style={{ width: '100%', padding: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border-primary)', borderRadius: 6, color: '#fff' }}
            />
          </div>
          
          {error && <div className="login-error" style={{ color: 'var(--accent-rose)', background: 'rgba(244, 63, 94, 0.1)', padding: 10, borderRadius: 6, fontSize: '0.8rem', marginBottom: 16 }}>{error}</div>}
          
          <button type="submit" className="btn btn-primary login-btn" disabled={loading} style={{ width: '100%', padding: '12px', fontWeight: 600 }}>
            {loading ? 'Authenticating...' : 'Sign In to Command Center'}
          </button>
        </form>
        
        <div className="login-footer" style={{ marginTop: 32, textAlign: 'center' }}>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>© 2026 NexusBroker Enterprise. All rights reserved.</p>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// BILLING & SUBSCRIPTION PAGE
// ══════════════════════════════════════════════════════════════
function BillingPage() {
  const [data, setData] = useState(null);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [billingError, setBillingError] = useState('');

  const loadBilling = async () => {
    setLoading(true);
    try {
      const [billingData, billingPlans] = await Promise.all([
        apiFetch('/api/billing'),
        apiFetch('/api/billing/plans')
      ]);
      setData(billingData);
      setPlans(billingPlans.plans || []);
    } catch (err) {
      console.error(err);
      setBillingError('Unable to load billing data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBilling();
  }, []);

  const formatCost = (val) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val || 0);
  };

  const changePlan = async (planKey) => {
    setSaving(true);
    setBillingError('');
    try {
      await apiFetch('/api/billing/plan', {
        method: 'POST',
        body: JSON.stringify({ plan: planKey }),
      });
      await loadBilling();
    } catch (err) {
      console.error(err);
      setBillingError(err.message || 'Failed to update plan.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="app-loader">Loading Subscription Status...</div>;
  if (billingError && !data) return <div className="empty-state">{billingError}</div>;
  if (!data) return <div className="empty-state">Unable to load billing data.</div>;

  const { organization, currentUsage, planDetails } = data;
  const usagePercent = Math.min((currentUsage / planDetails.limit) * 100, 100);

  const planFeatureDefaults = {
    free: ['5 USD budget cap', 'Evaluation usage', 'Community support'],
    pro: ['500 USD budget cap', 'Team collaboration', 'Priority support'],
    enterprise: ['10,000 USD budget cap', 'Dedicated onboarding', 'Compliance controls']
  };

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Subscription & Billing</h2>
          <p className="page-subtitle">Manage plan tiers, usage, and billing details for your organization.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 'var(--space-lg)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 'var(--space-lg)' }}>
          <div className="card shadow-glow" style={{ border: '1px solid var(--border-accent)' }}>
            <div className="card-header">
              <span className="card-title">Current Billing Snapshot</span>
            </div>
            <div style={{ display: 'grid', gap: '18px', marginTop: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div className="stat-label">Active Plan</div>
                  <div className="stat-value">{planDetails.name}</div>
                </div>
                <span className={`badge ${organization.plan === 'enterprise' ? 'badge-rose' : organization.plan === 'pro' ? 'badge-amber' : 'badge-slate'}`}>
                  {organization.plan.toUpperCase()}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div className="stat-label">Current Spend</div>
                  <div className="stat-value">{formatCost(currentUsage)}</div>
                </div>
                <div>
                  <div className="stat-label">Plan Allowance</div>
                  <div className="stat-value">{formatCost(planDetails.limit)}</div>
                </div>
              </div>

              <div style={{ padding: 16, background: 'var(--bg-primary)', borderRadius: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', marginBottom: 8 }}>
                  <span>Usage This Cycle</span>
                  <strong>{usagePercent.toFixed(1)}%</strong>
                </div>
                <div style={{ height: 10, background: 'rgba(255,255,255,0.05)', borderRadius: 999, overflow: 'hidden' }}>
                  <div style={{ width: `${usagePercent}%`, height: '100%', background: usagePercent > 90 ? 'var(--accent-rose)' : 'var(--accent-gradient)' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gap: 8, padding: 16, background: 'var(--bg-glass)', borderRadius: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="stat-label">Billing Status</span>
                  <span className="badge badge-emerald">Active</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="stat-label">Linked Account</span>
                  <span style={{ color: 'var(--accent-cyan)' }}>{organization.stripe_customer_id || 'Not Linked'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="stat-label">Organization</span>
                  <span>{organization.name}</span>
                </div>
              </div>

              <div>
                <button className="btn btn-primary" style={{ width: '100%' }} disabled>
                  Update Payment Method
                </button>
                <div style={{ marginTop: 8, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Stripe integration is optional for enterprise billing flows.
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header"><span className="card-title">Recommended Actions</span></div>
            <div style={{ marginTop: 16, display: 'grid', gap: 12 }}>
              <div style={{ padding: 16, background: 'var(--bg-glass)', borderRadius: 12 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>Need more budget?</div>
                <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>
                  Upgrade to Pro or Enterprise to expand your spending limit, unlock premium support, and enable dedicated compliance controls.
                </p>
              </div>

              <div style={{ padding: 16, background: 'var(--bg-glass)', borderRadius: 12 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>Manage Plan</div>
                <p style={{ margin: '8px 0 0', color: 'var(--text-secondary)' }}>
                  Choose a plan below and click the action button to update your subscription instantly.
                </p>
              </div>

              {billingError && (
                <div style={{ padding: 12, background: 'rgba(244, 63, 94, 0.12)', color: 'var(--accent-rose)', borderRadius: 10 }}>
                  {billingError}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header"><span className="card-title">Available Plans</span></div>
          <div style={{ display: 'grid', gap: '16px', marginTop: 16 }}>
            {plans.map(plan => {
              const isActive = organization.plan === plan.key;
              return (
                <div key={plan.key} style={{ padding: 20, borderRadius: 16, background: isActive ? 'rgba(59, 130, 246, 0.12)' : 'var(--bg-primary)', border: `1px solid ${isActive ? 'rgba(59, 130, 246, 0.4)' : 'var(--border-primary)'}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div>
                      <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{plan.name}</div>
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 4 }}>{plan.description}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{plan.priceUsd === 0 ? 'Free' : formatCost(plan.priceUsd)}</div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>/month</div>
                    </div>
                  </div>
                  <div style={{ marginTop: 16, display: 'grid', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                      <span>Budget Allowance</span>
                      <strong>{formatCost(plan.limit)}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                      <span>Support Level</span>
                      <strong>{plan.key === 'enterprise' ? 'Priority' : plan.key === 'pro' ? 'Standard' : 'Community'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                      <span>Hot-Swap Routing</span>
                      <strong>Included</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, gap: 12 }}>
                    <button
                      className={`btn ${isActive ? 'btn-secondary' : 'btn-primary'}`}
                      disabled={isActive || saving}
                      onClick={() => changePlan(plan.key)}
                      style={{ flex: 1 }}
                    >
                      {isActive ? 'Current Plan' : saving ? 'Updating...' : plan.key === 'free' ? 'Switch to Free' : `Switch to ${plan.name}`}
                    </button>
                    {isActive && <span className="badge badge-emerald">Active</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// AUDIT LOG PAGE
// ══════════════════════════════════════════════════════════════
function AuditLogPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/audit-logs')
      .then(data => setLogs(data.logs || []))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="app-loader">Retrieving Compliance Logs...</div>;

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Enterprise Audit Log</h2>
          <p className="page-subtitle">Verifiable trail of all administrative actions</p>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ padding: '16px', borderBottom: '1px solid var(--border-primary)', textAlign: 'left', fontSize: '0.85rem' }}>Timestamp</th>
              <th style={{ padding: '16px', borderBottom: '1px solid var(--border-primary)', textAlign: 'left', fontSize: '0.85rem' }}>Action</th>
              <th style={{ padding: '16px', borderBottom: '1px solid var(--border-primary)', textAlign: 'left', fontSize: '0.85rem' }}>User</th>
              <th style={{ padding: '16px', borderBottom: '1px solid var(--border-primary)', textAlign: 'left', fontSize: '0.85rem' }}>Entity</th>
              <th style={{ padding: '16px', borderBottom: '1px solid var(--border-primary)', textAlign: 'left', fontSize: '0.85rem' }}>Details</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr>
                <td colSpan="5" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-tertiary)' }}>
                  No audit events recorded yet.
                </td>
              </tr>
            ) : logs.map(log => (
              <tr key={log.id} style={{ borderBottom: '1px solid var(--border-primary)' }}>
                <td style={{ padding: '16px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{new Date(log.timestamp).toLocaleString()}</td>
                <td style={{ padding: '16px' }}>
                  <span className={`badge ${log.action.includes('CREATE') ? 'badge-emerald' : log.action.includes('DELETE') ? 'badge-rose' : 'badge-indigo'}`}>
                    {log.action}
                  </span>
                </td>
                <td style={{ padding: '16px', fontSize: '0.85rem' }}>{log.user_id}</td>
                <td style={{ padding: '16px', fontSize: '0.85rem' }}>
                  <span style={{ color: 'var(--text-tertiary)' }}>{log.entity_type}:</span> {log.entity_id}
                </td>
                <td style={{ padding: '16px', fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {log.metadata}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// SYSTEM SETTINGS PAGE
// ══════════════════════════════════════════════════════════════
function SettingsPage() {
  const [settings, setSettings] = useState({
    cache_enabled: true,
    cache_ttl: 3600,
    pii_masking: true,
    semantic_threshold: 0.88,
    openai_key: '',
    anthropic_key: ''
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch('/api/system/settings')
      .then(data => setSettings(prev => ({ ...prev, ...data })))
      .finally(() => setLoading(false));
  }, []);

  const saveSettings = async () => {
    setSaving(true);
    try {
      await apiFetch('/api/system/settings', {
        method: 'POST',
        body: JSON.stringify(settings)
      });
      alert('System configuration updated successfully!');
    } catch (err) {
      alert('Failed to save settings: ' + err.message);
    }
    setSaving(false);
  };

  if (loading) return <div className="app-loader">Loading System Configuration...</div>;

  return (
    <div className="animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">General Settings</h2>
          <p className="page-subtitle">Configure global platform behavior without touching environment files</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(400px, 1fr))', gap: 'var(--space-lg)' }}>
        {/* Intelligence Settings */}
        <div className="card shadow-glow">
          <div className="card-header"><span className="card-title">Intelligence & Optimization</span></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 16 }}>
            <SettingToggle 
              label="Enable Multi-Tier Caching" 
              desc="Live hotswap between Redis and Neural Semantic cache"
              value={settings.cache_enabled} 
              onChange={v => setSettings({ ...settings, cache_enabled: v })} 
            />
            <SettingInput 
              label="Cache TTL (Seconds)" 
              type="number" 
              value={settings.cache_ttl} 
              onChange={v => setSettings({ ...settings, cache_ttl: v })} 
            />
            <SettingInput 
              label="Semantic Similarity Threshold" 
              type="text" 
              desc="0.80 to 0.99 (Lower is broader, higher is stricter)"
              value={settings.semantic_threshold} 
              onChange={v => setSettings({ ...settings, semantic_threshold: v })} 
            />
          </div>
        </div>

        {/* Security Settings */}
        <div className="card">
          <div className="card-header"><span className="card-title">Security & Privacy</span></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 16 }}>
            <SettingToggle 
              label="PII Masking Engine" 
              desc="Real-time detection and vaulting of sensitive data"
              value={settings.pii_masking} 
              onChange={v => setSettings({ ...settings, pii_masking: v })} 
            />
            <div style={{ marginTop: 20, padding: 12, background: 'var(--bg-glass)', borderRadius: 8, fontSize: '0.75rem', color: 'var(--text-tertiary)', border: '1px solid var(--border-primary)' }}>
              🔒 Compliance: Changes to the PII engine are recorded in the immutable audit trail.
            </div>
          </div>
        </div>

        {/* Provider Keys (Secondary Override) */}
        <div className="card full-width">
          <div className="card-header">
            <span className="card-title">Dynamic Provider Keys (Global Overrides)</span>
          </div>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginBottom: 20 }}>
            Keys entered here override your server's .env file settings immediately and securely.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 32 }}>
            <SettingInput 
              label="OpenAI API Key Override" 
              type="password" 
              value={settings.openai_key} 
              onChange={v => setSettings({ ...settings, openai_key: v })} 
            />
            <SettingInput 
              label="Anthropic API Key Override" 
              type="password" 
              value={settings.anthropic_key} 
              onChange={v => setSettings({ ...settings, anthropic_key: v })} 
            />
          </div>
        </div>
      </div>

      <div style={{ marginTop: 32, display: 'flex', justifyContent: 'flex-end', gap: 16 }}>
        <button className="btn btn-primary" onClick={saveSettings} disabled={saving} style={{ padding: '12px 32px' }}>
          {saving ? 'Applying System Changes...' : 'Save Configuration'}
        </button>
      </div>
    </div>
  );
}

function SettingToggle({ label, desc, value, onChange }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <div>
        <div style={{ fontSize: '0.9rem', color: 'var(--text-primary)', fontWeight: 500 }}>{label}</div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{desc}</div>
      </div>
      <div 
        onClick={() => onChange(!value)} 
        style={{ 
          width: 48, height: 24, borderRadius: 12, background: value ? 'var(--accent-emerald)' : 'var(--bg-glass)', 
          cursor: 'pointer', position: 'relative', transition: 'all 0.2s', border: '1px solid var(--border-primary)'
        }}
      >
        <div style={{ 
          position: 'absolute', top: 2, left: value ? 26 : 2, width: 18, height: 18, 
          borderRadius: '50%', background: '#fff', transition: 'all 0.2s' 
        }} />
      </div>
    </div>
  );
}

function SettingInput({ label, type, value, desc, onChange }) {
  return (
    <div>
      <div style={{ fontSize: '0.9rem', color: 'var(--text-primary)', marginBottom: 4 }}>{label}</div>
      {desc && <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: 8 }}>{desc}</div>}
      <input 
        type={type} 
        value={value} 
        onChange={e => onChange(e.target.value)} 
        className="form-input"
        style={{ width: '100%', padding: '10px 12px', background: 'var(--bg-glass)', border: '1px solid var(--border-primary)', borderRadius: 4, color: '#fff' }}
      />
    </div>
  );
}
