# NexusBroker — Enterprise AI API Broker

<p align="center">
  <strong>Intelligent routing · Semantic caching · Token-based rate limiting · Prompt compression · PII masking</strong>
</p>

---

## Overview

NexusBroker is a high-performance AI API Broker that acts as a centralized control plane between your applications and LLM providers. It implements the architectural patterns described in the research paper *"Architectural Blueprint for High-Performance AI API Brokers"* to maximize cost efficiency and inference throughput.

### Key Features

| Feature | Description | Impact |
|---------|-------------|--------|
| **Intelligent Routing** | Semantic, cost-aware, cascading, and load-balanced routing strategies | Up to 85% cost reduction |
| **Multi-Tiered Caching** | Exact-match LRU + semantic vector similarity cache | 40-70% cost savings on repetitive workloads |
| **Token-Based Rate Limiting** | Token-bucket algorithm with per-key/team/global limits | Financial circuit-breaking |
| **Prompt Compression** | Statistical token importance scoring (LLMLingua-inspired) | 2-5x compression ratios |
| **PII Masking** | Context-preserving tokenization with reversible vault | GDPR/HIPAA compliance |
| **Budget Enforcement** | Daily/monthly caps with automatic circuit-breaking | Prevent runaway costs |
| **Real-Time Dashboard** | Premium glassmorphism UI with live SSE updates | Full operational visibility |

### Supported Providers

- **OpenAI** — GPT-4o, GPT-4o-mini, o1, o3-mini, GPT-3.5-turbo
- **Anthropic** — Claude 3.5 Sonnet, Claude 3 Opus, Claude 3 Haiku
- **Google** — Gemini 2.0 Flash, Gemini 1.5 Pro, Gemini 1.5 Flash
- **Ollama** — Llama 3, Mistral, CodeLlama, Phi-3, Qwen, DeepSeek-R1 (local, free)

---

## Quick Start

### 1. Install Dependencies

```bash
npm run setup
```

### 2. Configure Environment

```bash
cp server/.env.example server/.env
# Edit server/.env with your API keys
```

### 3. Start Development

```bash
npm run dev
```

This starts both the backend (port 3000) and dashboard (port 3001).

### 4. Access

- **Dashboard**: http://localhost:3001/dashboard/
- **Proxy API**: http://localhost:3000/v1/chat/completions
- **Admin API**: http://localhost:3000/admin/

---

## Usage

### Drop-in OpenAI Replacement

NexusBroker exposes an OpenAI-compatible API. Just change the base URL:

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://localhost:3000/v1",
    api_key="your-nexusbroker-key"
)

response = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### Routing Strategies

Set the `X-Routing-Strategy` header:

```bash
# Direct routing (default)
curl -X POST http://localhost:3000/v1/chat/completions \
  -H "Content-Type: application/json" \
  -H "X-Routing-Strategy: cost-aware" \
  -d '{"model":"gpt-4o","messages":[{"role":"user","content":"What is 2+2?"}]}'
```

| Strategy | Header Value | Behavior |
|----------|-------------|----------|
| Direct | `direct` | Use requested model as-is |
| Cost-Aware | `cost-aware` | Classify intent → cheapest capable model |
| Semantic | `semantic` | Route by semantic intent classification |
| Cascading | `cascading` | Try cheap first, escalate on failure |
| Load-Balanced | `load-balanced` | Round-robin across healthy providers |

---

## Architecture

```
Client App → NexusBroker Proxy → [Auth] → [Rate Limit] → [PII Mask] 
  → [Cache Check] → [Compress] → [Route] → Provider API
  → [Unmask PII] → [Cache Store] → [Log] → Client App
```

### Tech Stack

- **Backend**: Node.js 20+ / Fastify 5
- **Database**: SQLite (sql.js, pure JS)
- **Frontend**: React 18 / Vite 6
- **Styling**: Vanilla CSS with glassmorphism design system

---

## API Reference

### Proxy Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/v1/chat/completions` | OpenAI-compatible chat completion proxy |
| GET | `/v1/models` | List all supported models with pricing |

### Dashboard API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/metrics` | Real-time metrics snapshot |
| GET | `/api/metrics/stream` | SSE stream for live updates |
| GET | `/api/analytics` | Usage analytics (query: `?days=7`) |
| GET | `/api/providers` | Provider health status |
| GET | `/api/cache` | Cache statistics |
| GET | `/api/pricing` | Full pricing matrix |

### Admin API (requires `X-Api-Key`)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/admin/keys` | List all API keys |
| POST | `/admin/keys` | Create new API key |
| DELETE | `/admin/keys/:id` | Revoke an API key |
| POST | `/admin/providers/healthcheck` | Run provider health checks |
| DELETE | `/admin/cache` | Clear all caches |

---

## License

MIT
