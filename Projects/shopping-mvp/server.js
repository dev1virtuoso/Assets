import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, ROOT } from './src/config.js';
import { getHealth } from './src/ollama.js';
import { ProductRepository } from './src/database.js';
import {
  AnalyticsError,
  AnalyticsRepository,
  isValidVisitorId,
  PROFILE_OPTIONS,
  regionLabel,
} from './src/analytics.js';
import { HybridRetriever } from './src/retrieval.js';
import { SessionStore } from './src/sessions.js';
import { ShoppingPipeline } from './src/pipeline.js';

const PUBLIC_DIR = path.join(ROOT, 'public');
const __filename = fileURLToPath(import.meta.url);
const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('invalid JSON body');
  }
}

async function readJsonLines(file, limit = 1000) {
  try {
    const text = await fs.readFile(file, 'utf8');
    const lines = text.split('\n').filter(Boolean);
    return lines.slice(-limit).map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

function safeLimit(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(500, Math.max(1, Math.trunc(number)));
}

/**
 * Coarse region from trusted edge headers only. The raw IP is used transiently
 * to classify loopback/private networks and is never written to the database.
 * IP geolocation gives an approximate network location, not nationality.
 */
export function coarseRegionFromRequest(req) {
  const headerNames = [
    ['cf-ipcountry', 'cloudflare'],
    ['x-vercel-ip-country', 'vercel'],
    ['cloudfront-viewer-country', 'cloudfront'],
    ['x-country-code', 'edge'],
  ];
  for (const [header, source] of headerNames) {
    const value = String(req.headers[header] || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(value) && value !== 'XX' && value !== 'T1') {
      return { region: value, source };
    }
  }
  const address = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  const isPrivate = address === '::1'
    || address === 'localhost'
    || /^127\./.test(address)
    || /^10\./.test(address)
    || /^192\.168\./.test(address)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(address)
    || /^f[cd][0-9a-f]{2}:/i.test(address)
    || /^fe80:/i.test(address);
  return isPrivate
    ? { region: 'local', source: 'local-network' }
    : { region: 'unknown', source: 'unresolved' };
}

function privacyError(res, error) {
  if (error instanceof AnalyticsError) {
    const status = error.code === 'ANALYTICS_CONSENT_REQUIRED' ? 403 : 400;
    json(res, status, { error: error.code, message: error.message });
    return true;
  }
  return false;
}

function traceFromResult({ result, sessionId, message }) {
  const decision = result.decision || {};
  return {
    traceId: result.traceId,
    timestamp: new Date().toISOString(),
    sessionId,
    message,
    mode: result.mode,
    answer: result.message,
    quickReplies: result.quickReplies || [],
    products: (result.products || []).map((product) => ({
      id: product.id,
      rank: product.rank,
      name: product.name,
      brand: product.brand,
      category: product.category,
      price: product.price,
      stock: product.stock,
      finalScore: product.finalScore,
      exact: product.exact,
      unmet: product.unmet,
      evidence: product.evidence,
      verification: product.verification,
    })),
    decision: {
      intent: decision.intent,
      needs: decision.needs,
      hardConstraints: decision.hardConstraints,
      softPreferences: decision.softPreferences,
      clarification: decision.clarification,
      counts: decision.counts,
      generation: decision.generation,
      verification: decision.verification
        ? {
            status: decision.verification.status,
            error: decision.verification.error,
            results: decision.verification.results,
          }
        : null,
      retrieval: decision.retrieval
        ? {
            vectorStatus: decision.retrieval.vectorStatus,
            vectorError: decision.retrieval.vectorError,
          }
        : null,
      timings: decision.timings,
      errors: decision.errors,
      models: decision.models,
      qwen: decision.qwen || null,
    },
  };
}

async function appendTrace(trace) {
  await fs.mkdir(path.dirname(config.data.tracesFile), { recursive: true });
  await fs.appendFile(config.data.tracesFile, JSON.stringify(trace) + '\n', 'utf8');
}

function summarizeTraces(traces) {
  const modes = {};
  for (const trace of traces) modes[trace.mode] = (modes[trace.mode] || 0) + 1;
  const durations = traces
    .map((trace) => trace.decision?.timings?.totalMs)
    .filter((value) => Number.isFinite(value))
    .sort((a, b) => a - b);
  const total = traces.length;
  const p95 = durations.length ? durations[Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)] : null;
  return {
    total,
    modes,
    avgMs: durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : null,
    p95Ms: p95,
    fallbackGenerations: traces.filter((trace) => trace.decision?.generation?.usedFallback).length,
    warnings: traces.filter((trace) => (trace.decision?.errors || []).length > 0).length,
  };
}

async function serveStatic(req, res, pathname) {
  let relative = pathname === '/' ? '/index.html' : pathname;
  relative = decodeURIComponent(relative);
  const target = path.resolve(PUBLIC_DIR, `.${relative}`);
  if (!target.startsWith(PUBLIC_DIR + path.sep) && target !== path.join(PUBLIC_DIR, 'index.html')) {
    json(res, 403, { error: 'forbidden' });
    return;
  }
  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) throw new Error('directory');
    const content = await fs.readFile(target);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Content-Length': content.length,
      'Cache-Control': target.endsWith('index.html') ? 'no-store' : 'public, max-age=60',
    });
    res.end(content);
  } catch {
    json(res, 404, { error: 'not found' });
  }
}

export async function createApp({
  database = new ProductRepository(),
  retriever = null,
  sessions = new SessionStore(),
} = {}) {
  database.init();
  const analytics = new AnalyticsRepository(database.db);
  analytics.purgeExpired(config.analytics.retentionDays);
  const products = database.list();
  if (!retriever) retriever = new HybridRetriever(products);
  await retriever.init();
  const pipeline = new ShoppingPipeline({ retriever, sessions });
  const startedAt = new Date().toISOString();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        const health = await getHealth();
        json(res, 200, {
          ...health,
          server: {
            startedAt,
            catalogSize: products.length,
            countsByCategory: database.countsByCategory(),
            database: database.stats(),
            embeddingIndexReady: retriever.dense.ready,
            embeddingError: retriever.dense.error,
          },
          config: {
            thresholds: config.thresholds,
            retrieval: config.retrieval,
            models: config.models,
          },
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/traces') {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
        const all = await readJsonLines(config.data.tracesFile, 300);
        const traces = all.slice(-limit).reverse();
        json(res, 200, { stats: summarizeTraces(all), traces });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/eval') {
        try {
          const report = JSON.parse(await fs.readFile(config.data.evalReport, 'utf8'));
          json(res, 200, report);
        } catch {
          json(res, 200, { available: false });
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/catalog') {
        const category = url.searchParams.get('category') || null;
        const brand = url.searchParams.get('brand') || null;
        const maxPrice = url.searchParams.get('maxPrice');
        const inStockOnly = url.searchParams.get('inStock') === '1' || url.searchParams.get('inStock') === 'true';
        const rows = database.query({
          category,
          brand,
          maxPrice: maxPrice === null ? null : Number(maxPrice),
          inStockOnly,
          limit: safeLimit(url.searchParams.get('limit'), 100),
        });
        json(res, 200, {
          engine: 'sqlite',
          total: database.count(),
          countsByCategory: database.countsByCategory(),
          filters: { category, brand, maxPrice: maxPrice === null ? null : Number(maxPrice), inStockOnly },
          products: rows.map((product) => ({
            id: product.id,
            name: product.name,
            brand: product.brand,
            category: product.category,
            price: product.price,
            stock: product.stock,
            rating: product.rating,
          })),
        });
        return;
      }

      /* ── Consent-gated first-party analytics + privacy centre ─────────── */
      if (req.method === 'GET' && pathname === '/api/privacy/options') {
        json(res, 200, {
          policyVersion: config.analytics.policyVersion,
          profileOptions: PROFILE_OPTIONS,
          minCohort: config.analytics.minCohort,
          retentionDays: config.analytics.retentionDays,
        });
        return;
      }

      if (req.method === 'GET' && pathname === '/api/privacy/me') {
        const visitorId = url.searchParams.get('visitorId') || '';
        if (!isValidVisitorId(visitorId)) {
          json(res, 400, { error: 'INVALID_VISITOR', message: 'Invalid visitor id' });
          return;
        }
        try {
          json(res, 200, analytics.getSelfData(visitorId));
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/privacy/export') {
        const visitorId = url.searchParams.get('visitorId') || '';
        if (!isValidVisitorId(visitorId)) {
          json(res, 400, { error: 'INVALID_VISITOR', message: 'Invalid visitor id' });
          return;
        }
        try {
          const payload = analytics.getExport(visitorId);
          const body = JSON.stringify(payload, null, 2);
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="shopping-mvp-analytics-export.json"',
            'Content-Length': Buffer.byteLength(body),
            'Cache-Control': 'no-store',
          });
          res.end(body);
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'DELETE' && pathname === '/api/privacy/me') {
        const visitorId = url.searchParams.get('visitorId') || '';
        if (!isValidVisitorId(visitorId)) {
          json(res, 400, { error: 'INVALID_VISITOR', message: 'Invalid visitor id' });
          return;
        }
        try {
          const removed = analytics.deleteVisitor(visitorId);
          json(res, 200, { deleted: true, removed });
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/analytics/consent') {
        const payload = await readBody(req);
        if (!isValidVisitorId(payload.visitorId) || typeof payload.analytics !== 'boolean') {
          json(res, 400, { error: 'INVALID_CONSENT', message: 'visitorId and boolean analytics are required' });
          return;
        }
        try {
          const { region, source } = coarseRegionFromRequest(req);
          const state = analytics.setConsent({
            visitorId: payload.visitorId,
            analytics: payload.analytics,
            policyVersion: config.analytics.policyVersion,
            region,
            regionSource: source,
          });
          json(res, 200, state);
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/analytics/events') {
        const payload = await readBody(req);
        if (!isValidVisitorId(payload.visitorId) || !Array.isArray(payload.events)) {
          json(res, 400, { error: 'INVALID_EVENTS', message: 'visitorId and events[] are required' });
          return;
        }
        if (payload.events.length > config.analytics.maxEventsPerBatch) {
          json(res, 400, { error: 'TOO_MANY_EVENTS', message: `At most ${config.analytics.maxEventsPerBatch} events per request` });
          return;
        }
        try {
          const result = analytics.recordEvents(payload.visitorId, payload.events, { maxBatch: config.analytics.maxEventsPerBatch });
          json(res, 200, result);
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/analytics/purchases') {
        const payload = await readBody(req);
        if (!isValidVisitorId(payload.visitorId) || typeof payload.productId !== 'string') {
          json(res, 400, { error: 'INVALID_PURCHASE', message: 'visitorId and productId are required' });
          return;
        }
        if (payload.quantity !== undefined && (!Number.isInteger(payload.quantity) || payload.quantity < 1 || payload.quantity > 10)) {
          json(res, 400, { error: 'INVALID_QUANTITY', message: 'quantity must be an integer from 1 to 10' });
          return;
        }
        try {
          const purchase = analytics.recordPurchase({
            visitorId: payload.visitorId,
            productId: payload.productId,
            quantity: payload.quantity ?? 1,
          });
          json(res, 201, purchase);
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'POST' && pathname === '/api/privacy/profile') {
        const payload = await readBody(req);
        if (!isValidVisitorId(payload.visitorId)) {
          json(res, 400, { error: 'INVALID_VISITOR', message: 'Invalid visitor id' });
          return;
        }
        try {
          const profile = analytics.setProfile({
            visitorId: payload.visitorId,
            gender: payload.gender,
            ageGroup: payload.ageGroup,
            country: payload.country,
          });
          json(res, 200, { profile });
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'GET' && pathname === '/api/insights') {
        try {
          const days = Number(url.searchParams.get('days')) || 30;
          const insights = analytics.getInsights({ days, minCohort: config.analytics.minCohort });
          json(res, 200, { ...insights, ipRegionDisclaimer: 'IP 僅用於推估粗略網路地區，不能推斷國籍。', regionLabels: { local: regionLabel('local'), unknown: regionLabel('unknown') } });
        } catch (error) {
          if (!privacyError(res, error)) throw error;
        }
        return;
      }

      if (req.method === 'POST' && (pathname === '/api/chat' || pathname === '/api/chat/stream')) {
        const payload = await readBody(req);
        const message = String(payload.message || '').trim();
        if (!message) {
          json(res, 400, { error: '請輸入訊息' });
          return;
        }
        if (message.length > 2000) {
          json(res, 400, { error: '訊息太長，請控制在 2000 字以內' });
          return;
        }
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined;
        const stream = pathname === '/api/chat/stream';
        if (!stream) {
          try {
            const result = await pipeline.chat({ sessionId, message });
            const trace = traceFromResult({ result, sessionId: result.sessionId, message });
            await appendTrace(trace);
            json(res, 200, result);
          } catch (error) {
            console.error('[chat] failed:', error);
            json(res, 500, { error: '處理訊息時發生錯誤，請稍後再試。', detail: error?.message || String(error) });
          }
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders?.();
        let closed = false;
        res.on('close', () => {
          closed = true;
        });
        const writeEvent = (event, data) => {
          if (closed) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        try {
          const result = await pipeline.chat({
            sessionId,
            message,
            onProgress: (event) => writeEvent('progress', event),
          });
          const trace = traceFromResult({ result, sessionId: result.sessionId, message });
          await appendTrace(trace);
          writeEvent('result', result);
        } catch (error) {
          console.error('[chat/stream] failed:', error);
          writeEvent('error', { error: '處理訊息時發生錯誤，請稍後再試。', detail: error?.message || String(error) });
        } finally {
          if (!closed) res.end();
        }
        return;
      }

      if (pathname.startsWith('/api/')) {
        json(res, 404, { error: 'not found' });
        return;
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') {
        json(res, 405, { error: 'method not allowed' });
        return;
      }
      await serveStatic(req, res, pathname === '/' ? '/' : pathname);
    } catch (error) {
      console.error('[server] request failed:', error);
      if (!res.headersSent) json(res, 500, { error: 'internal error', detail: error?.message || String(error) });
      else res.end();
    }
  });

  return { server, pipeline, retriever, sessions, database, analytics };
}

async function warmModels() {
  // Local MLX runners are much slower on the first request. Load the chat and
  // decision models in the background after startup so the UI's first question
  // does not pay the full cold-start cost.
  try {
    await fetch(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.models.chat,
        messages: [{ role: 'user', content: '嗨' }],
        stream: false,
        think: false,
        options: { num_ctx: 8192, num_predict: 1 },
        keep_alive: '15m',
      }),
      signal: AbortSignal.timeout(120000),
    });
  } catch (error) {
    console.warn('[warm] chat model:', error?.message || error);
  }
  try {
    await fetch(`${config.ollamaUrl}/v1/systemone`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.models.decision,
        state: '暖機',
        questions: {
          warm: { type: 'noul', instructions: 'Is this a warm-up request?' },
        },
        keep_alive: '15m',
      }),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    console.warn('[warm] decision model:', error?.message || error);
  }
}

async function main() {
  const { server } = await createApp();
  server.listen(config.port, config.host, () => {
    console.log(`\n  Shopping MVP`);
    console.log(`  ➜  http://${config.host}:${config.port}`);
    console.log(`  decision=${config.models.decision}  chat=${config.models.chat}  embed=${config.models.embedding}`);
    console.log(`  database=sqlite (${config.data.database})\n`);
    warmModels();
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (IS_MAIN) {
  main().catch((error) => {
    console.error('Failed to start:', error);
    process.exit(1);
  });
}
