import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

function numberFromEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export const config = {
  host: process.env.HOST || '127.0.0.1',
  port: numberFromEnv('PORT', 8787),
  ollamaUrl: (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, ''),
  models: {
    decision: process.env.DECISION_MODEL || 'clef-flash',
    chat: process.env.CHAT_MODEL || 'qwen3.5:9b-mlx',
    embedding: process.env.EMBEDDING_MODEL || 'bge-m3',
  },
  thresholds: {
    shoppingIntent: numberFromEnv('SHOPPING_INTENT_THRESHOLD', 0.55),
    maybeIntent: numberFromEnv('MAYBE_INTENT_THRESHOLD', 0.32),
    choiceAccept: 0.55,
    originChoiceAccept: 0.88,
  },
  retrieval: {
    bm25TopK: 30,
    vectorTopK: 30,
    rerankK: numberFromEnv('RERANK_K', 4),
    finalK: numberFromEnv('FINAL_K', 3),
    rrfK: 60,
  },
  generation: {
    maxTokens: 300,
    timeoutMs: numberFromEnv('GENERATION_TIMEOUT_MS', 240000),
  },
  extraction: {
    timeoutMs: numberFromEnv('EXTRACTION_TIMEOUT_MS', 180000),
  },
  decision: {
    timeoutMs: numberFromEnv('DECISION_TIMEOUT_MS', 60000),
  },
  analytics: {
    policyVersion: process.env.PRIVACY_POLICY_VERSION || '2026-12-21-v1',
    retentionDays: numberFromEnv('ANALYTICS_RETENTION_DAYS', 180),
    minCohort: numberFromEnv('INSIGHTS_K_ANONYMITY', 5),
    maxEventsPerBatch: 20,
  },
  data: {
    sessionsDir: path.join(ROOT, 'data', 'sessions'),
    tracesFile: path.join(ROOT, 'data', 'logs', 'traces.ndjson'),
    embeddingCache: path.join(ROOT, 'data', 'cache', 'embeddings.json'),
    scoreCache: path.join(ROOT, 'data', 'cache', 'clef_scores.json'),
    database: process.env.SHOPPING_DB
      ? path.resolve(process.env.SHOPPING_DB)
      : path.join(ROOT, 'data', 'shopping.db'),
    evalDataset: path.join(ROOT, 'data', 'eval_set.jsonl'),
    evalReport: path.join(ROOT, 'data', 'eval-report.json'),
  },
};
