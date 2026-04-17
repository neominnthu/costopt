/**
 * NexusBroker — Core Proxy Handler
 * The central request processing pipeline:
 * 1. Authenticate API key
 * 2. Check rate limits & budget
 * 3. PII detection & masking
 * 4. Cache lookup
 * 5. Prompt compression
 * 6. Intelligent routing
 * 7. Provider dispatch
 * 8. Response processing & telemetry
 */
import { validateApiKey, logRequest } from '../core/database.js';
import { countResponseTokens } from '../core/tokenCounter.js';
import { calculateCost } from '../config/pricing.js';
import { getProviderForModel, complete as providerComplete } from '../providers/registry.js';
import { routeRequest } from '../routing/engine.js';
import { lookupCache, storeInCache } from '../cache/manager.js';
import { unmaskResponse, shouldRerouteToLocal } from '../security/piiMasker.js';
import { checkRateLimit, checkBudget } from '../security/rateLimiter.js';
import { telemetry } from '../telemetry/collector.js';
import { executeCpuTask } from '../workers/pool.js';
import config from '../config/index.js';

/**
 * Register proxy routes on the Fastify app
 */
export function registerProxyRoutes(app) {

  // ─── OpenAI-Compatible Chat Completions Endpoint ───
  app.post('/v1/chat/completions', async (request, reply) => {
    const startTime = Date.now();
    const requestId = crypto.randomUUID();

    let apiKeyRecord = null;
    let routingDecision = null;
    let piiSession = null;
    let compressionStats = null;
    let cacheResult = null;

    try {
      // ═══ STEP 1: Authentication ═══
      const authHeader = request.headers['authorization'];
      const xApiKey = request.headers['x-api-key'];
      let rawKey = null;

      if (authHeader?.startsWith('Bearer ')) {
        rawKey = authHeader.slice(7);
      } else if (xApiKey) {
        rawKey = xApiKey;
      }

      if (rawKey && rawKey !== 'nb-admin-change-me-in-production') {
        apiKeyRecord = validateApiKey(rawKey);
        if (!apiKeyRecord) {
          reply.code(401);
          return { error: { message: 'Invalid API key', type: 'authentication_error' } };
        }
      }

      const apiKeyId = apiKeyRecord?.id || 'anonymous';
      const orgId = apiKeyRecord?.org_id || 'org_default';
      const body = request.body;

      if (!body?.model || !body?.messages) {
        reply.code(400);
        return { error: { message: 'Missing required fields: model, messages', type: 'invalid_request_error' } };
      }

      // ═══ STEP 2: Token Estimation & Rate Limiting (Threaded) ═══
      const inputTokenEstimate = await executeCpuTask('countTokensTask', body.messages);
      const estimatedOutputTokens = body.max_tokens || Math.min(inputTokenEstimate * 2, 4096);
      const totalEstimatedTokens = inputTokenEstimate + estimatedOutputTokens;

      const rateLimitResult = await checkRateLimit(apiKeyId, totalEstimatedTokens, apiKeyRecord, orgId);
      if (!rateLimitResult.allowed) {
        telemetry.recordRateLimitHit();
        reply.code(429);
        reply.header('Retry-After', Math.ceil((rateLimitResult.retryAfterMs || 60000) / 1000));
        return {
          error: {
            message: rateLimitResult.reason,
            type: 'rate_limit_error',
            retry_after_ms: rateLimitResult.retryAfterMs,
          },
        };
      }

      // ═══ STEP 3: Budget Check ═══
      const costEstimate = calculateCost(body.model, inputTokenEstimate, estimatedOutputTokens);
      const budgetResult = await checkBudget(apiKeyId, costEstimate.totalCost, apiKeyRecord, orgId);
      if (!budgetResult.allowed) {
        telemetry.recordBudgetExceeded();
        reply.code(429);
        return {
          error: {
            message: budgetResult.reason,
            type: 'budget_exceeded',
            budget: budgetResult,
          },
        };
      }

      // ═══ STEP 4: PII Detection & Masking ═══
      let processedMessages = body.messages;
      let piiDetected = false;
      let piiFieldsMasked = 0;

      if (config.security.piiMaskingEnabled) {
        const maskResult = await executeCpuTask('maskMessagesTask', body.messages);
        processedMessages = maskResult.maskedMessages || maskResult.messages;
        piiSession = maskResult.session;
        piiDetected = maskResult.totalDetections > 0;
        piiFieldsMasked = maskResult.totalDetections;

        // Dynamic sensitivity routing to local model
        if (shouldRerouteToLocal(maskResult.sensitivityScore)) {
          body.model = 'llama3.2'; // Reroute to local Ollama model
          body._sensitivityRerouted = true;
        }
      }

      // ═══ STEP 5: Cache Lookup ═══
      cacheResult = await lookupCache(processedMessages, body.model, apiKeyId);
      if (cacheResult) {
        const latency = Date.now() - startTime;
        const cachedResponse = cacheResult.response;

        // Log cache hit
        logRequest({
          apiKeyId,
          model: cacheResult.model || body.model,
          provider: 'cache',
          routingStrategy: 'cache-hit',
          inputTokens: inputTokenEstimate,
          outputTokens: cacheResult.outputTokens || 0,
          inputCostUsd: 0,
          outputCostUsd: 0,
          totalCostUsd: 0,
          latencyMs: latency,
          cacheHit: true,
          cacheType: cacheResult.type,
          piiDetected,
          piiFieldsMasked,
          statusCode: 200,
        });

        telemetry.recordRequest({
          model: body.model,
          provider: 'cache',
          totalTokens: inputTokenEstimate,
          inputTokens: inputTokenEstimate,
          outputTokens: 0,
          totalCostUsd: 0,
          latencyMs: latency,
          cacheHit: true,
          routingStrategy: `cache-${cacheResult.type}`,
          estimatedSavings: costEstimate.totalCost,
        });

        // Unmask PII in cached response if needed
        let responseToSend = cachedResponse;
        if (piiSession && typeof cachedResponse === 'object' && cachedResponse.choices) {
          responseToSend = {
            ...cachedResponse,
            choices: cachedResponse.choices.map(c => ({
              ...c,
              message: {
                ...c.message,
                content: unmaskResponse(c.message.content, piiSession),
              },
            })),
          };
        }

        return responseToSend;
      }

      // ═══ STEP 6: Prompt Compression (Threaded) ═══
      if (config.compression.enabled && !body.stream) {
        const compressionResult = await executeCpuTask('compressTask', processedMessages);
        if (compressionResult.tokensSaved > 0) {
          processedMessages = compressionResult.compressedMessages;
          compressionStats = { ratio: (inputTokenEstimate - compressionResult.tokensSaved) / inputTokenEstimate, tokensSaved: compressionResult.tokensSaved };
        }
      }

      // ═══ STEP 7: Intelligent Routing ═══
      const routingStrategy = request.headers['x-routing-strategy'] || 'direct';
      routingDecision = routeRequest({ ...body, messages: processedMessages }, routingStrategy);

      const actualModel = routingDecision.selectedModel;
      const actualProvider = getProviderForModel(actualModel);

      // ═══ STEP 9: Provider Request Composition ═══
      const providerRequest = {
        ...body,
        model: actualModel,
        messages: processedMessages,
        _provider: actualProvider,
      };

      // ═══ STEP 10: Provider Dispatch with Timeout & Abort Propagation ═══
      const timeoutSignal = AbortSignal.timeout(60000);
      const controller = new AbortController();
      request.raw.on('close', () => controller.abort());
      timeoutSignal.addEventListener('abort', () => controller.abort());

      const result = await providerComplete(providerRequest, controller.signal);

        if (result.stream) {
          reply.raw.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'X-NexusBroker-Request-Id': requestId,
            'X-NexusBroker-Model': actualModel,
            'X-NexusBroker-Provider': actualProvider,
            'X-NexusBroker-Routing': routingDecision.strategy,
          });

          let outputText = '';
          const reader = result.stream.getReader?.() || result.stream;
          const decoder = new TextDecoder();

          try {
            if (typeof reader.read === 'function') {
              // Web ReadableStream
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                const chunk = decoder.decode(value, { stream: true });
                reply.raw.write(chunk);

                // Try to extract content for token counting
                const lines = chunk.split('\n').filter(l => l.startsWith('data: '));
                for (const line of lines) {
                  try {
                    const json = JSON.parse(line.slice(6));
                    const delta = json.choices?.[0]?.delta?.content;
                    if (delta) outputText += delta;
                  } catch { /* ignore parse errors in stream */ }
                }
              }
            } else {
              // Node.js Readable
              for await (const chunk of reader) {
                const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
                reply.raw.write(text);

                const lines = text.split('\n').filter(l => l.startsWith('data: '));
                for (const line of lines) {
                  try {
                    const json = JSON.parse(line.slice(6));
                    const delta = json.choices?.[0]?.delta?.content;
                    if (delta) outputText += delta;
                  } catch { /* ignore */ }
                }
              }
            }
          } catch (streamErr) {
            reply.raw.write(`data: ${JSON.stringify({ error: streamErr.message })}\n\n`);
          }

          reply.raw.write('data: [DONE]\n\n');
          reply.raw.end();

          // Log streaming request
          const latency = Date.now() - startTime;
          const outputTokens = countResponseTokens(outputText);
          const cost = calculateCost(actualModel, inputTokenEstimate, outputTokens);

          logRequest({
            apiKeyId,
            model: actualModel,
            provider: actualProvider,
            routingStrategy: routingDecision.strategy,
            inputTokens: inputTokenEstimate,
            outputTokens,
            inputCostUsd: cost.inputCost,
            outputCostUsd: cost.outputCost,
            totalCostUsd: cost.totalCost,
            latencyMs: latency,
            cacheHit: false,
            compressed: !!compressionStats,
            compressionRatio: compressionStats?.ratio || 1.0,
            intelligenceReasoning: routingDecision?.reasoning || null,
            piiDetected,
            piiFieldsMasked,
            statusCode: 200,
          });

          telemetry.recordRequest({
            model: actualModel,
            provider: actualProvider,
            totalTokens: inputTokenEstimate + outputTokens,
            inputTokens: inputTokenEstimate,
            outputTokens,
            totalCostUsd: cost.totalCost,
            latencyMs: latency,
            cacheHit: false,
            compressed: !!compressionStats,
            tokensSaved: compressionStats?.tokensSaved || 0,
            routingStrategy: routingDecision.strategy,
            routingSavings: routingDecision.costSavingsEstimate * cost.totalCost,
          });

          return; // Already sent via raw stream
        }

      const latency = Date.now() - startTime;

      // Token counting from response
      const outputTokens = result.usage?.completion_tokens || 0;
      const actualInputTokens = result.usage?.prompt_tokens || inputTokenEstimate;
      const cost = calculateCost(actualModel, actualInputTokens, outputTokens);

      // Unmask PII in response
      if (piiSession && result.choices) {
        for (const choice of result.choices) {
          if (choice.message?.content) {
            choice.message.content = unmaskResponse(choice.message.content, piiSession);
          }
        }
      }

      // Store in cache asynchronously (fire-and-forget to avoid blocking response)
      storeInCache(body.messages, body.model, result, apiKeyId, actualInputTokens, outputTokens).catch(err => {
        console.error('Cache store error:', err.message);
      });

      // Add broker metadata headers
      reply.header('X-NexusBroker-Request-Id', requestId);
      reply.header('X-NexusBroker-Model', actualModel);
      reply.header('X-NexusBroker-Provider', actualProvider);
      reply.header('X-NexusBroker-Routing', routingDecision.strategy);
      reply.header('X-NexusBroker-Input-Tokens', actualInputTokens);
      reply.header('X-NexusBroker-Output-Tokens', outputTokens);
      reply.header('X-NexusBroker-Cost-USD', cost.totalCost.toFixed(6));
      if (compressionStats) {
        reply.header('X-NexusBroker-Compression-Ratio', compressionStats.ratio.toFixed(2));
      }

      // Log request
      logRequest({
        orgId,
        apiKeyId,
        model: actualModel,
        provider: actualProvider,
        routingStrategy: routingDecision.strategy,
        inputTokens: actualInputTokens,
        outputTokens,
        inputCostUsd: cost.inputCost,
        outputCostUsd: cost.outputCost,
        totalCostUsd: cost.totalCost,
        latencyMs: latency,
        cacheHit: false,
        compressed: !!compressionStats,
        compressionRatio: compressionStats?.ratio || 1.0,
        intelligenceReasoning: routingDecision?.reasoning || null,
        piiDetected,
        piiFieldsMasked,
        statusCode: 200,
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip,
      });

      telemetry.recordRequest({
        orgId,
        model: actualModel,
        provider: actualProvider,
        totalTokens: actualInputTokens + outputTokens,
        inputTokens: actualInputTokens,
        outputTokens,
        totalCostUsd: cost.totalCost,
        latencyMs: latency,
        cacheHit: false,
        compressed: !!compressionStats,
        tokensSaved: compressionStats?.tokensSaved || 0,
        routingStrategy: routingDecision.strategy,
        routingSavings: routingDecision.costSavingsEstimate * cost.totalCost,
        piiDetected,
      });

      return result;

    } catch (error) {
      const latency = Date.now() - startTime;
      const statusCode = error.status || 502;

      telemetry.recordProviderError(
        routingDecision?.selectedModel || 'unknown',
        error
      );

      logRequest({
        orgId,
        apiKeyId: apiKeyRecord?.id || 'anonymous',
        model: request.body?.model || 'unknown',
        provider: error._meta?.provider || 'unknown',
        routingStrategy: routingDecision?.strategy || 'direct',
        latencyMs: latency,
        statusCode,
        errorMessage: error.message,
      });

      reply.code(statusCode);
      return {
        error: {
          message: error.message,
          type: 'provider_error',
          provider: error._meta?.provider || error.provider,
          request_id: requestId,
        },
      };
    }
  });

  // ─── Models List (OpenAI-compatible) ───
  app.get('/v1/models', async () => {
    const { getAllPricing } = await import('../config/pricing.js');
    const models = getAllPricing();
    return {
      object: 'list',
      data: models.map(m => ({
        id: m.modelId,
        object: 'model',
        owned_by: m.provider,
        permission: [],
        _nexusbroker: {
          tier: m.tier,
          inputPer1M: m.inputPer1M,
          outputPer1M: m.outputPer1M,
          contextWindow: m.contextWindow,
        },
      })),
    };
  });
}

export default { registerProxyRoutes };
