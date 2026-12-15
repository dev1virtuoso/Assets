import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
import { config } from './config.js';
import { PRODUCTS } from './catalog.js';
import { cosineSimilarity, embed, normalizeVector } from './ollama.js';

const CJK_RUN = /[\u3400-\u4dbf\u4e00-\u9fff]+/g;
const ASCII_WORD = /[a-z0-9]+/g;

export const CATEGORY_ALIASES = {
  laptop: '筆電 筆記型電腦 電腦 macbook notebook',
  smartphone: '手機 智慧型手機 iphone android',
  headphones: '耳機 耳罩 真無線 藍牙耳機 降噪耳機 耳麥',
  smartwatch: '智慧手錶 運動錶 手錶 apple watch 穿戴裝置',
  tablet: '平板 平板電腦 ipad',
};

/**
 * CJK-friendly tokenizer: latin words plus unigrams and bigrams for each CJK
 * run. Bigrams give "防水"/"雙肩" useful specificity without needing a
 * dictionary or external segmenter.
 */
export function tokenize(text) {
  const normalized = String(text || '')
    .normalize('NFKC')
    .toLowerCase();
  const tokens = [];
  for (const word of normalized.match(ASCII_WORD) || []) {
    tokens.push(word);
  }
  for (const run of normalized.match(CJK_RUN) || []) {
    const chars = [...run];
    for (const char of chars) tokens.push(char);
    for (let i = 0; i < chars.length - 1; i += 1) tokens.push(chars[i] + chars[i + 1]);
  }
  return tokens;
}

function countTerms(tokens) {
  const counts = new Map();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  return counts;
}

export class BM25Index {
  constructor(documents, { k1 = 1.5, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.documents = documents;
    this.docCount = documents.length;
    this.termFrequencies = [];
    this.docLengths = [];
    this.documentFrequency = new Map();
    for (const document of documents) {
      const tokens = tokenize(document.text);
      const frequencies = countTerms(tokens);
      this.termFrequencies.push(frequencies);
      this.docLengths.push(tokens.length);
      for (const term of frequencies.keys()) {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) || 0) + 1);
      }
    }
    this.averageLength = this.docLengths.reduce((sum, length) => sum + length, 0) / Math.max(1, this.docCount);
  }

  idf(term) {
    const df = this.documentFrequency.get(term) || 0;
    return Math.log(1 + (this.docCount - df + 0.5) / (df + 0.5));
  }

  search(query, { allowedIds = null, topK = 30 } = {}) {
    const queryTokens = tokenize(query);
    if (!queryTokens.length) return [];
    const allowed = allowedIds ? new Set(allowedIds) : null;
    const scores = [];
    for (let i = 0; i < this.documents.length; i += 1) {
      const id = this.documents[i].id;
      if (allowed && !allowed.has(id)) continue;
      const frequencies = this.termFrequencies[i];
      const length = this.docLengths[i];
      let score = 0;
      for (const term of queryTokens) {
        const tf = frequencies.get(term);
        if (!tf) continue;
        const denominator = tf + this.k1 * (1 - this.b + this.b * (length / this.averageLength));
        score += this.idf(term) * ((tf * (this.k1 + 1)) / denominator);
      }
      if (score > 0) scores.push({ id, score });
    }
    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, topK);
  }
}

/**
 * Dense retrieval backed by Ollama embeddings (bge-m3 by default). Product
 * vectors are cached on disk; the query vector is embedded per request. If the
 * embedding model is unavailable retrieval degrades to BM25.
 */
export class DenseIndex {
  constructor(products) {
    this.products = products;
    this.vectors = new Map();
    this.ready = false;
    this.error = null;
    this.initPromise = null;
    this.checksum = crypto
      .createHash('sha1')
      .update(products.map((product) => `${product.id}:${product.embeddingText}`).join('\n'))
      .digest('hex');
  }

  async init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.#init();
    return this.initPromise;
  }

  async #init() {
    try {
      let cached;
      try {
        cached = JSON.parse(await fs.readFile(config.data.embeddingCache, 'utf8'));
      } catch {
        cached = null;
      }
      if (
        cached &&
        cached.model === config.models.embedding &&
        cached.checksum === this.checksum &&
        cached.vectors &&
        this.products.every((product) => Array.isArray(cached.vectors[product.id]))
      ) {
        for (const product of this.products) {
          this.vectors.set(product.id, normalizeVector(cached.vectors[product.id]));
        }
        this.ready = true;
        return;
      }

      const vectors = [];
      for (let offset = 0; offset < this.products.length; offset += 8) {
        const batch = this.products.slice(offset, offset + 8);
        const embedded = await embed(batch.map((product) => product.embeddingText));
        vectors.push(...embedded);
      }
      for (let i = 0; i < this.products.length; i += 1) {
        this.vectors.set(this.products[i].id, normalizeVector(vectors[i]));
      }
      await fs.mkdir(path.dirname(config.data.embeddingCache), { recursive: true }).catch(() => {});
      await fs.writeFile(
        config.data.embeddingCache,
        JSON.stringify({
          model: config.models.embedding,
          dimension: vectors[0]?.length || 0,
          checksum: this.checksum,
          createdAt: new Date().toISOString(),
          vectors: Object.fromEntries(this.vectors),
        }),
        'utf8',
      );
      this.ready = true;
    } catch (error) {
      this.error = error?.message || 'embedding index unavailable';
      this.ready = false;
    }
  }

  async search(query, { allowedIds = null, topK = 30 } = {}) {
    if (!this.ready) return [];
    let queryVector;
    try {
      [queryVector] = await embed([query]);
    } catch (error) {
      this.error = error?.message || 'query embedding failed';
      return [];
    }
    const normalizedQuery = normalizeVector(queryVector);
    const allowed = allowedIds ? new Set(allowedIds) : null;
    const scores = [];
    for (const product of this.products) {
      if (allowed && !allowed.has(product.id)) continue;
      const vector = this.vectors.get(product.id);
      if (!vector) continue;
      scores.push({ id: product.id, score: cosineSimilarity(normalizedQuery, vector) });
    }
    scores.sort((a, b) => b.score - a.score);
    return scores.slice(0, topK);
  }
}

export function reciprocalRankFusion(lists, { k = 60 } = {}) {
  const fused = new Map();
  for (const list of lists) {
    list.forEach((entry, index) => {
      const current = fused.get(entry.id) || { id: entry.id, score: 0, sources: [] };
      current.score += 1 / (k + index + 1);
      current.sources.push({ list: entry.list, rank: index + 1, score: entry.score });
      fused.set(entry.id, current);
    });
  }
  return [...fused.values()].sort((a, b) => b.score - a.score);
}

export class HybridRetriever {
  constructor(products = PRODUCTS) {
    this.products = products;
    this.productById = new Map(products.map((product) => [product.id, product]));
    this.bm25 = new BM25Index(
      products.map((product) => ({
        id: product.id,
        text: `${product.searchText} ${CATEGORY_ALIASES[product.category] || ''}`,
      })),
    );
    this.dense = new DenseIndex(products);
  }

  async init() {
    await this.dense.init();
    return this;
  }

  async retrieve({ query, allowedIds, bm25TopK = config.retrieval.bm25TopK, vectorTopK = config.retrieval.vectorTopK, rrfK = config.retrieval.rrfK }) {
    const allowed = new Set(allowedIds);
    const bm25Results = this.bm25.search(query, { allowedIds: allowed, topK: bm25TopK });
    const vectorResults = await this.dense.search(query, { allowedIds: allowed, topK: vectorTopK });
    const fusionLists = [
      bm25Results.map((entry) => ({ ...entry, list: 'bm25' })),
      vectorResults.map((entry) => ({ ...entry, list: 'vector' })),
    ];
    const fused = reciprocalRankFusion(fusionLists, { k: rrfK }).filter((entry) => allowed.has(entry.id));
    return {
      bm25: bm25Results,
      vector: vectorResults,
      fused,
      vectorStatus: this.dense.ready ? 'ok' : 'unavailable',
      vectorError: this.dense.error,
    };
  }
}
