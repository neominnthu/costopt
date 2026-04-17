/**
 * NexusBroker — Telemetry & Metrics Collector
 * Real-time in-memory metrics for dashboard consumption.
 */

class TelemetryCollector {
  constructor() {
    this.startTime = Date.now();

    // Real-time counters
    this.counters = {
      totalRequests: 0,
      totalTokens: 0,
      totalInputTokens: 0,
      totalOutputTokens: 0,
      totalCostUsd: 0,
      cacheHits: 0,
      cacheMisses: 0,
      compressionEvents: 0,
      tokensSavedByCompression: 0,
      piiDetections: 0,
      rateLimitHits: 0,
      budgetExceeded: 0,
      providerErrors: 0,
      routingDecisions: {},
    };

    // Sliding window for recent latency tracking (last 1000 requests)
    this.latencyWindow = [];
    this.maxWindowSize = 1000;

    // Per-second throughput (last 60 seconds)
    this.throughputRing = new Array(60).fill(0);
    this.lastSecond = Math.floor(Date.now() / 1000);

    // Cost savings tracking
    this.savings = {
      caching: 0,
      compression: 0,
      routing: 0,
    };

    // SSE subscribers for live dashboard updates
    this.subscribers = new Set();
  }

  /**
   * Record a completed request
   */
  recordRequest(data) {
    this.counters.totalRequests++;
    this.counters.totalTokens += data.totalTokens || 0;
    this.counters.totalInputTokens += data.inputTokens || 0;
    this.counters.totalOutputTokens += data.outputTokens || 0;
    this.counters.totalCostUsd += data.totalCostUsd || 0;

    if (data.cacheHit) this.counters.cacheHits++;
    else this.counters.cacheMisses++;

    if (data.compressed) {
      this.counters.compressionEvents++;
      this.counters.tokensSavedByCompression += data.tokensSaved || 0;
    }

    if (data.piiDetected) this.counters.piiDetections++;

    // Track routing strategy
    const strategy = data.routingStrategy || 'direct';
    this.counters.routingDecisions[strategy] = (this.counters.routingDecisions[strategy] || 0) + 1;

    // Latency tracking
    if (data.latencyMs !== undefined) {
      this.latencyWindow.push(data.latencyMs);
      if (this.latencyWindow.length > this.maxWindowSize) {
        this.latencyWindow.shift();
      }
    }

    // Throughput tracking
    const currentSecond = Math.floor(Date.now() / 1000);
    if (currentSecond !== this.lastSecond) {
      // Zero out old slots
      const elapsed = Math.min(currentSecond - this.lastSecond, 60);
      for (let i = 0; i < elapsed; i++) {
        this.throughputRing[(currentSecond - i) % 60] = 0;
      }
      this.lastSecond = currentSecond;
    }
    this.throughputRing[currentSecond % 60]++;

    // Savings tracking
    if (data.cacheHit) {
      this.savings.caching += data.estimatedSavings || data.totalCostUsd || 0;
    }
    if (data.compressionSavings) {
      this.savings.compression += data.compressionSavings;
    }
    if (data.routingSavings) {
      this.savings.routing += data.routingSavings;
    }

    // Push to SSE subscribers
    this._broadcast({
      type: 'request',
      timestamp: new Date().toISOString(),
      model: data.model,
      provider: data.provider,
      tokens: data.totalTokens,
      cost: data.totalCostUsd,
      latency: data.latencyMs,
      cacheHit: data.cacheHit,
      strategy: data.routingStrategy,
    });
  }

  recordRateLimitHit() {
    this.counters.rateLimitHits++;
  }

  recordBudgetExceeded() {
    this.counters.budgetExceeded++;
  }

  recordProviderError(provider, error) {
    this.counters.providerErrors++;
    this._broadcast({
      type: 'error',
      timestamp: new Date().toISOString(),
      provider,
      error: error?.message || String(error),
    });
  }

  /**
   * Calculate latency percentiles
   */
  getLatencyPercentiles() {
    if (this.latencyWindow.length === 0) {
      return { p50: 0, p75: 0, p90: 0, p95: 0, p99: 0, avg: 0 };
    }

    const sorted = [...this.latencyWindow].sort((a, b) => a - b);
    const len = sorted.length;
    const percentile = (p) => sorted[Math.floor(len * p / 100)] || 0;

    return {
      p50: percentile(50),
      p75: percentile(75),
      p90: percentile(90),
      p95: percentile(95),
      p99: percentile(99),
      avg: Math.round(sorted.reduce((s, v) => s + v, 0) / len),
      min: sorted[0],
      max: sorted[len - 1],
    };
  }

  /**
   * Get current throughput (requests per second, last 10s average)
   */
  getCurrentThroughput() {
    const currentSecond = Math.floor(Date.now() / 1000);
    let sum = 0;
    for (let i = 1; i <= 10; i++) {
      sum += this.throughputRing[(currentSecond - i) % 60] || 0;
    }
    return (sum / 10).toFixed(1);
  }

  /**
   * Get full dashboard metrics snapshot
   */
  getSnapshot() {
    const uptime = Math.floor((Date.now() - this.startTime) / 1000);
    const cacheTotal = this.counters.cacheHits + this.counters.cacheMisses;

    return {
      uptime,
      uptimeFormatted: this._formatUptime(uptime),
      counters: { ...this.counters },
      latency: this.getLatencyPercentiles(),
      throughput: {
        current: this.getCurrentThroughput(),
        unit: 'rps',
      },
      cache: {
        hitRate: cacheTotal > 0 ? (this.counters.cacheHits / cacheTotal * 100).toFixed(1) + '%' : '0%',
        hits: this.counters.cacheHits,
        misses: this.counters.cacheMisses,
      },
      savings: {
        total: (this.savings.caching + this.savings.compression + this.savings.routing).toFixed(4),
        bySource: {
          caching: this.savings.caching.toFixed(4),
          compression: this.savings.compression.toFixed(4),
          routing: this.savings.routing.toFixed(4),
        },
      },
    };
  }

  /**
   * Subscribe to real-time events (SSE)
   */
  subscribe(reply) {
    this.subscribers.add(reply);
    return () => this.subscribers.delete(reply);
  }

  _broadcast(event) {
    const data = JSON.stringify(event);
    for (const subscriber of this.subscribers) {
      try {
        subscriber.raw.write(`data: ${data}\n\n`);
      } catch {
        this.subscribers.delete(subscriber);
      }
    }
  }

  _formatUptime(seconds) {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    const parts = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(' ');
  }
}

// Singleton
const telemetry = new TelemetryCollector();
export default telemetry;
export { telemetry };
