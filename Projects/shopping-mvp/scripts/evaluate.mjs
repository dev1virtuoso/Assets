#!/usr/bin/env node
/**
 * Offline evaluator for Shopping MVP's extraction + filtering + retrieval pipeline.
 *
 * Usage:
 *   node scripts/evaluate.mjs --limit 24 --stratified
 *   node scripts/evaluate.mjs --limit 36 --stratified --generate
 *   node scripts/evaluate.mjs
 *
 * Report labels are synthetic (built from catalogue metadata) — see
 * scripts/build-eval.mjs. Generation is off by default to keep the evaluation
 * focused on intent, slots, hard filtering, recall and ranking, and to avoid
 * minutes of LLM prose per case.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { ProductRepository } from '../src/database.js';
import { checkProduct } from '../src/filters.js';
import { HybridRetriever } from '../src/retrieval.js';
import { ShoppingPipeline } from '../src/pipeline.js';

let PRODUCT_BY_ID = new Map();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATASET = path.join(ROOT, 'data', 'eval_set.jsonl');
const REPORT = path.join(ROOT, 'data', 'eval-report.json');
const DETAILS = path.join(ROOT, 'data', 'eval-results.json');

function parseArgs(argv) {
  const args = { limit: null, stratified: false, generate: false, seed: 7, out: REPORT };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--limit') args.limit = Number(argv[++i]);
    else if (arg === '--stratified') args.stratified = true;
    else if (arg === '--generate') args.generate = true;
    else if (arg === '--seed') args.seed = Number(argv[++i]);
    else if (arg === '--out') args.out = path.resolve(argv[++i]);
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/evaluate.mjs [--limit N] [--stratified] [--generate] [--seed N] [--out path]');
      process.exit(0);
    }
  }
  return args;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(items, random) {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function stratifiedSample(rows, limit, seed) {
  if (!limit || limit >= rows.length) return rows;
  const random = mulberry32(seed);
  const groups = new Map();
  for (const row of rows) {
    const key = row.expected.mode;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const entries = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const total = rows.length;
  const quotas = new Map();
  for (const [key, items] of entries) {
    quotas.set(key, Math.max(1, Math.floor((limit * items.length) / total)));
  }
  let assigned = [...quotas.values()].reduce((sum, value) => sum + value, 0);
  const remainders = entries
    .map(([key, items]) => ({ key, remainder: (limit * items.length) / total - Math.floor((limit * items.length) / total), size: items.length }))
    .sort((a, b) => b.remainder - a.remainder || b.size - a.size);
  let cursor = 0;
  while (assigned < limit && remainders.length) {
    const item = remainders[cursor % remainders.length];
    if (quotas.get(item.key) < item.size) {
      quotas.set(item.key, quotas.get(item.key) + 1);
      assigned += 1;
    }
    cursor += 1;
    if (cursor > remainders.length * limit) break;
  }
  const selected = [];
  for (const [key, items] of entries) {
    selected.push(...shuffle(items, random).slice(0, quotas.get(key) || 0));
  }
  return selected;
}

function atomsFromExpected(expected) {
  const atoms = new Set();
  if (expected.category && !['unknown', 'other'].includes(expected.category)) atoms.add(`category:${expected.category}`);
  if (expected.budgetMax !== null) atoms.add(`budget_max:${expected.budgetMax}`);
  if (expected.budgetMin !== null) atoms.add(`budget_min:${expected.budgetMin}`);
  if (expected.origin) atoms.add(`origin:${expected.origin}`);
  for (const key of expected.targetUsers || []) atoms.add(`target:${key}`);
  for (const key of expected.mustHave || []) atoms.add(`must:${key}`);
  for (const key of expected.softPreferences || []) atoms.add(`soft:${key}`);
  for (const key of expected.useCases || []) atoms.add(`use:${key}`);
  for (const key of expected.colors || []) atoms.add(`color:${key}`);
  for (const key of expected.notMaterials || []) atoms.add(`not_material:${key}`);
  for (const key of expected.notOrigins || []) atoms.add(`not_origin:${key}`);
  for (const key of expected.notBrands || []) atoms.add(`not_brand:${String(key).toLowerCase()}`);
  for (const key of expected.notColors || []) atoms.add(`not_color:${key}`);
  return atoms;
}

function atomsFromNeeds(needs) {
  const atoms = new Set();
  if (!needs) return atoms;
  if (needs.category && !['unknown', 'other'].includes(needs.category)) atoms.add(`category:${needs.category}`);
  if (needs.budgetMax !== null) atoms.add(`budget_max:${needs.budgetMax}`);
  if (needs.budgetMin !== null) atoms.add(`budget_min:${needs.budgetMin}`);
  if (needs.origin) atoms.add(`origin:${needs.origin}`);
  for (const key of needs.targetUsers || []) atoms.add(`target:${key}`);
  for (const key of needs.mustHave || []) atoms.add(`must:${key}`);
  for (const key of needs.softPreferences || []) atoms.add(`soft:${key}`);
  for (const key of needs.useCases || []) atoms.add(`use:${key}`);
  for (const key of needs.colors || []) atoms.add(`color:${key}`);
  for (const key of needs.notMaterials || []) atoms.add(`not_material:${key}`);
  for (const key of needs.notOrigins || []) atoms.add(`not_origin:${key}`);
  for (const key of needs.notBrands || []) atoms.add(`not_brand:${String(key).toLowerCase()}`);
  for (const key of needs.notColors || []) atoms.add(`not_color:${key}`);
  return atoms;
}

function expectedNeedObject(expected) {
  return {
    category: expected.category,
    budgetMax: expected.budgetMax,
    budgetMin: expected.budgetMin,
    quantity: 1,
    origin: expected.origin,
    targetUsers: expected.targetUsers || [],
    mustHave: expected.mustHave || [],
    softPreferences: expected.softPreferences || [],
    useCases: expected.useCases || [],
    styles: expected.styles || [],
    colors: expected.colors || [],
    notMaterials: expected.notMaterials || [],
    notOrigins: expected.notOrigins || [],
    notBrands: expected.notBrands || [],
    notColors: expected.notColors || [],
    semanticQuery: '',
  };
}

function precisionRecall(tp, fp, fn) {
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

function ndcgAtK(relevantIds, actualIds, k = 3) {
  const actual = actualIds.slice(0, k);
  const relevant = new Set(relevantIds);
  let dcg = 0;
  actual.forEach((id, index) => {
    if (relevant.has(id)) dcg += 1 / Math.log2(index + 2);
  });
  const idealHits = Math.min(k, relevant.size);
  let idcg = 0;
  for (let i = 0; i < idealHits; i += 1) idcg += 1 / Math.log2(i + 2);
  return idcg ? dcg / idcg : 0;
}

function safeAverage(values) {
  const finite = values.filter((value) => Number.isFinite(value));
  return finite.length ? finite.reduce((sum, value) => sum + value, 0) / finite.length : 0;
}

function percentile(values, p) {
  const finite = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!finite.length) return null;
  return finite[Math.min(finite.length - 1, Math.ceil(finite.length * p) - 1)];
}

function makeEmptyStats() {
  return {
    count: 0,
    intentTotal: 0,
    intentCorrect: 0,
    modeTotal: 0,
    modeCorrect: 0,
    slotTp: 0,
    slotFp: 0,
    slotFn: 0,
    eligibleCases: 0,
    recallSum: 0,
    top1Hits: 0,
    ndcgSum: 0,
    hardReturned: 0,
    hardSatisfied: 0,
    clarifyTotal: 0,
    clarifyCorrect: 0,
    latencies: [],
  };
}

function addCaseToStats(stats, record) {
  const { row, result } = record;
  const expected = row.expected;
  const decision = result.decision || {};
  const actualMode = result.mode;
  const predictedIntent = Boolean(decision.intent && Number(decision.intent.probability) >= config.thresholds.shoppingIntent);
  stats.count += 1;
  stats.intentTotal += 1;
  if (predictedIntent === expected.intent) stats.intentCorrect += 1;
  stats.modeTotal += 1;
  if (actualMode === expected.mode) stats.modeCorrect += 1;
  if (Number.isFinite(decision.timings?.totalMs)) stats.latencies.push(decision.timings.totalMs);
  if (expected.mode === 'clarify') {
    stats.clarifyTotal += 1;
    if (actualMode === 'clarify') stats.clarifyCorrect += 1;
  }
  if (expected.intent) {
    const expectedAtoms = atomsFromExpected(expected);
    const predictedAtoms = atomsFromNeeds(decision.needs);
    for (const atom of expectedAtoms) {
      if (predictedAtoms.has(atom)) stats.slotTp += 1;
      else stats.slotFn += 1;
    }
    for (const atom of predictedAtoms) {
      if (!expectedAtoms.has(atom)) stats.slotFp += 1;
    }
  }
  if (expected.mode === 'recommend' && expected.eligibleIds.length) {
    stats.eligibleCases += 1;
    const actualIds = (result.products || []).filter((product) => product.exact).map((product) => product.id);
    const top3 = actualIds.slice(0, 3);
    const hits = top3.filter((id) => expected.eligibleIds.includes(id)).length;
    stats.recallSum += hits / Math.min(3, expected.eligibleIds.length);
    if (top3[0] && expected.eligibleIds.includes(top3[0])) stats.top1Hits += 1;
    stats.ndcgSum += ndcgAtK(expected.eligibleIds, top3, 3);
    const expectedNeed = expectedNeedObject(expected);
    for (const product of result.products || []) {
      if (!product.exact) continue;
      stats.hardReturned += 1;
      const fullProduct = PRODUCT_BY_ID.get(product.id);
      if (fullProduct && checkProduct(fullProduct, expectedNeed).ok) stats.hardSatisfied += 1;
    }
  }
}

function summarizeStats(stats) {
  const slot = precisionRecall(stats.slotTp, stats.slotFp, stats.slotFn);
  return {
    count: stats.count,
    intentAccuracy: stats.intentTotal ? stats.intentCorrect / stats.intentTotal : 0,
    modeAccuracy: stats.modeTotal ? stats.modeCorrect / stats.modeTotal : 0,
    clarifyAccuracy: stats.clarifyTotal ? stats.clarifyCorrect / stats.clarifyTotal : 0,
    slotPrecision: slot.precision,
    slotRecall: slot.recall,
    slotF1: slot.f1,
    eligibleCases: stats.eligibleCases,
    recallAt3: stats.eligibleCases ? stats.recallSum / stats.eligibleCases : 0,
    top1HitRate: stats.eligibleCases ? stats.top1Hits / stats.eligibleCases : 0,
    ndcgAt3: stats.eligibleCases ? stats.ndcgSum / stats.eligibleCases : 0,
    hardSatisfactionRate: stats.hardReturned ? stats.hardSatisfied / stats.hardReturned : 0,
    avgLatencyMs: safeAverage(stats.latencies),
    p95LatencyMs: percentile(stats.latencies, 0.95),
    avgLatencySeconds: safeAverage(stats.latencies) / 1000,
  };
}

function groupKey(row) {
  if (row.expected.intent === false) return 'non_shopping';
  return row.expected.category;
}

function buildReport({ allRows, sample, records, args, startedAt, complete }) {
  const overall = makeEmptyStats();
  const groups = new Map();
  const expectedModes = {};
  const predictedModes = {};
  for (const record of records) {
    addCaseToStats(overall, record);
    const key = groupKey(record.row);
    if (!groups.has(key)) groups.set(key, makeEmptyStats());
    addCaseToStats(groups.get(key), record);
    expectedModes[record.row.expected.mode] = (expectedModes[record.row.expected.mode] || 0) + 1;
    predictedModes[record.result.mode] = (predictedModes[record.result.mode] || 0) + 1;
  }
  const byCategory = {};
  for (const [key, stats] of groups) byCategory[key] = summarizeStats(stats);
  return {
    available: true,
    generatedAt: new Date().toISOString(),
    datasetSize: allRows.length,
    sampleSize: records.length,
    complete,
    durationMs: Date.now() - startedAt,
    metrics: summarizeStats(overall),
    byCategory,
    meta: {
      chatModel: config.models.chat,
      decisionModel: config.models.decision,
      embeddingModel: config.models.embedding,
      databaseEngine: 'node:sqlite',
      generateAnswers: args.generate,
      sampling: args.stratified ? 'stratified by expected mode' : 'document order',
      requestedLimit: args.limit,
      seed: args.seed,
      expectedModes,
      predictedModes,
      note: 'Synthetic labelled regression set. Slot F1 excludes the independent style field; style and soft preference overlap by design. Answer-level guard metrics are only meaningful with --generate.',
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const startedAt = Date.now();
  const raw = await fs.readFile(DATASET, 'utf8');
  const allRows = raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const sample = args.stratified ? stratifiedSample(allRows, args.limit, args.seed) : (args.limit ? allRows.slice(0, args.limit) : allRows);
  console.log(`Evaluating ${sample.length}/${allRows.length} cases; generate=${args.generate}`);
  const repository = new ProductRepository();
  repository.init();
  const products = repository.list();
  PRODUCT_BY_ID = new Map(products.map((product) => [product.id, product]));
  const retriever = new HybridRetriever(products);
  await retriever.init();
  const pipeline = new ShoppingPipeline({ retriever, sessions: null });
  const records = [];
  let guardFailures = 0;

  for (let index = 0; index < sample.length; index += 1) {
    const row = sample[index];
    const started = Date.now();
    let result;
    try {
      result = await pipeline.process({
        message: row.message,
        history: [],
        previousNeed: null,
        clarifyRounds: 0,
        awaitingClarification: false,
        generateAnswer: args.generate,
      });
    } catch (error) {
      result = {
        traceId: `eval-error-${row.id}`,
        mode: 'error',
        message: '',
        quickReplies: [],
        products: [],
        decision: { intent: { probability: null }, timings: { totalMs: Date.now() - started }, needs: null, error: error?.message || String(error) },
      };
    }
    const elapsed = Date.now() - started;
    if (args.generate && result.decision?.generation?.usedFallback && result.decision?.generation?.guard && !result.decision.generation.guard.ok) {
      guardFailures += 1;
    }
    records.push({ row, result, elapsedMs: elapsed });
    const partial = buildReport({ allRows, sample, records, args, startedAt, complete: false });
    if (args.generate) partial.metrics.answerGuardFailureCount = guardFailures;
    await fs.writeFile(args.out, JSON.stringify(partial, null, 2), 'utf8');
    const intended = row.expected.mode.padEnd(10);
    console.log(`[${String(index + 1).padStart(2, '0')}/${sample.length}] ${row.id} ${intended} -> ${String(result.mode).padEnd(16)} ${(elapsed / 1000).toFixed(1)}s  ${row.message.slice(0, 42)}`);
  }

  const report = buildReport({ allRows, sample, records, args, startedAt, complete: true });
  if (args.generate) report.metrics.answerGuardFailureCount = guardFailures;
  await fs.writeFile(args.out, JSON.stringify(report, null, 2), 'utf8');
  await fs.writeFile(
    DETAILS,
    JSON.stringify(records.map((record) => ({
      id: record.row.id,
      message: record.row.message,
      expected: record.row.expected,
      actualMode: record.result.mode,
      actualMessage: record.result.message,
      needs: record.result.decision?.needs || null,
      products: (record.result.products || []).map((product) => ({ id: product.id, name: product.name, exact: product.exact, finalScore: product.finalScore, unmet: product.unmet })),
      errors: record.result.decision?.errors || [],
      timings: record.result.decision?.timings || null,
    })), null, 2),
    'utf8',
  );
  const m = report.metrics;
  console.log('\nReport:', args.out);
  console.log(`Intent ${(m.intentAccuracy * 100).toFixed(1)}% · Slot F1 ${(m.slotF1 * 100).toFixed(1)}% · Mode ${(m.modeAccuracy * 100).toFixed(1)}% · Recall@3 ${(m.recallAt3 * 100).toFixed(1)}% · Top-1 ${(m.top1HitRate * 100).toFixed(1)}% · NDCG@3 ${m.ndcgAt3.toFixed(3)} · Hard ${(m.hardSatisfactionRate * 100).toFixed(1)}%`);
  console.log(`Avg latency ${m.avgLatencyMs ? (m.avgLatencyMs / 1000).toFixed(1) : '—'}s · samples ${report.sampleSize}/${report.datasetSize}`);
  repository.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
