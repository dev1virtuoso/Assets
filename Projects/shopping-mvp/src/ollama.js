import { config } from './config.js';

export class OllamaError extends Error {
  constructor(message, { status = 0, body = '', endpoint = '' } = {}) {
    super(message);
    this.name = 'OllamaError';
    this.status = status;
    this.body = body;
    this.endpoint = endpoint;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function postJson(endpoint, payload, { timeoutMs = 60000, retries = 1 } = {}) {
  const url = `${config.ollamaUrl}${endpoint}`;
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const body = (await response.text()).slice(0, 2000);
        const retryable = response.status >= 500 || response.status === 429;
        if (retryable && attempt < retries) {
          lastError = new OllamaError(`Ollama ${endpoint} responded ${response.status}`, {
            status: response.status,
            body,
            endpoint,
          });
          await sleep(400);
          continue;
        }
        throw new OllamaError(`Ollama ${endpoint} 回應 ${response.status}`, {
          status: response.status,
          body,
          endpoint,
        });
      }
      return await response.json();
    } catch (error) {
      if (error instanceof OllamaError) {
        if (attempt < retries && (error.status === 0 || error.status >= 500)) {
          lastError = error;
          await sleep(400);
          continue;
        }
        throw error;
      }
      lastError = error;
      if (attempt < retries) {
        await sleep(400);
        continue;
      }
      const reason = error?.name === 'TimeoutError' ? `逾時（${timeoutMs} ms）` : error?.message || '未知錯誤';
      throw new OllamaError(`無法連線至 Ollama（${endpoint}）：${reason}`, { endpoint });
    }
  }
  throw lastError;
}

export async function listModels() {
  const response = await fetch(`${config.ollamaUrl}/api/tags`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Ollama tags 回應 ${response.status}`);
  const data = await response.json();
  return (data.models || []).map((model) => ({
    name: model.name,
    size: model.size,
    capabilities: model.capabilities || [],
    modifiedAt: model.modified_at,
  }));
}

export async function getHealth() {
  const started = Date.now();
  try {
    const models = await listModels();
    const has = (name) => models.some((model) => model.name === name || model.name.startsWith(`${name}:`) || model.name === `${name}:latest`);
    return {
      ok: true,
      latencyMs: Date.now() - started,
      ollamaUrl: config.ollamaUrl,
      models,
      required: {
        decision: { name: config.models.decision, ready: has(config.models.decision) },
        chat: { name: config.models.chat, ready: has(config.models.chat) },
        embedding: { name: config.models.embedding, ready: has(config.models.embedding) },
      },
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      ollamaUrl: config.ollamaUrl,
      error: error?.message || 'Ollama 無法連線',
      models: [],
      required: {
        decision: { name: config.models.decision, ready: false },
        chat: { name: config.models.chat, ready: false },
        embedding: { name: config.models.embedding, ready: false },
      },
    };
  }
}

/**
 * Clef's typed-decision endpoint. Every question is answered in one forward
 * pass; the result preserves the question names and includes probabilities.
 */
export async function systemOne({ state, questions, keepAlive = '15m' }) {
  const data = await postJson(
    '/v1/systemone',
    {
      model: config.models.decision,
      state,
      questions,
      keep_alive: keepAlive,
    },
    { timeoutMs: config.decision.timeoutMs, retries: 1 },
  );
  return {
    answers: data.answers || {},
    usage: data.usage || {},
    model: data.model || config.models.decision,
  };
}

/**
 * Regular LLM call restricted to a JSON Schema. Returns the parsed object plus
 * timing metadata from Ollama.
 */
export async function chatJson({
  messages,
  schema,
  temperature = 0,
  maxTokens = 400,
  timeoutMs = config.extraction.timeoutMs,
  numCtx = 8192,
}) {
  const data = await postJson(
    '/api/chat',
    {
      model: config.models.chat,
      messages,
      stream: false,
      think: false,
      format: schema,
      options: {
        temperature,
        top_p: 0.9,
        num_ctx: numCtx,
        num_predict: maxTokens,
      },
      keep_alive: '15m',
    },
    { timeoutMs, retries: 1 },
  );
  const content = data.message?.content ?? '';
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    // Some model backends still wrap JSON in a fence. Recover the first object.
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new OllamaError('LLM 回覆不是合法的 JSON', {
        endpoint: '/api/chat',
        body: String(content).slice(0, 1000),
      });
    }
    parsed = JSON.parse(match[0]);
  }
  return {
    data: parsed,
    raw: content,
    timing: {
      totalMs: Math.round((data.total_duration || 0) / 1e6),
      loadMs: Math.round((data.load_duration || 0) / 1e6),
      evalMs: Math.round((data.eval_duration || 0) / 1e6),
      promptEvalCount: data.prompt_eval_count || 0,
      evalCount: data.eval_count || 0,
      doneReason: data.done_reason || '',
    },
  };
}

/** Batch embeddings through Ollama; nomic/bge models return one vector per input. */
export async function embed(texts, { timeoutMs = 120000 } = {}) {
  const input = Array.isArray(texts) ? texts : [texts];
  const data = await postJson(
    '/api/embed',
    {
      model: config.models.embedding,
      input,
      truncate: true,
      keep_alive: '15m',
    },
    { timeoutMs, retries: 1 },
  );
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== input.length) {
    throw new OllamaError('Embedding 回傳格式不符', { endpoint: '/api/embed' });
  }
  return data.embeddings;
}

export function normalizeVector(vector) {
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (!norm) return vector.slice();
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / Math.sqrt(normA * normB);
}
