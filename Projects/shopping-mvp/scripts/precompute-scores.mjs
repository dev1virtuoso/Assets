#!/usr/bin/env node
/**
 * Precomputes clef-flash soft-preference verdicts for the seeded catalogue.
 *
 * The catalogue is small and static, so scoring each product once at build time
 * makes interactive reranking instant and deterministic. New or changed
 * products automatically miss the cache and are scored live by scoreCandidates.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { ProductRepository } from '../src/database.js';
import { systemOne } from '../src/ollama.js';
import {
  buildAllScoreSpecs,
  buildScoreState,
  fitQuestionsFor,
  normalizeScoreAnswer,
  scoreCacheChecksum,
} from '../src/scoring.js';

const repository = new ProductRepository();
repository.init();
const PRODUCTS = repository.list();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'data', 'cache', 'clef_scores.json');
const args = process.argv.slice(2);
const only = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null;
const limitIndex = args.indexOf('--limit');
const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : null;

async function readExisting(checksum) {
  try {
    const cached = JSON.parse(await fs.readFile(OUTPUT, 'utf8'));
    if (cached.version === 1 && cached.model === config.models.decision && cached.checksum === checksum && cached.scores) {
      return cached.scores;
    }
  } catch {
    // Build from scratch.
  }
  return {};
}

async function save(scores) {
  await fs.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.writeFile(
    OUTPUT,
    JSON.stringify({
      version: 1,
      model: config.models.decision,
      checksum: scoreCacheChecksum(PRODUCTS),
      createdAt: new Date().toISOString(),
      scores,
    }, null, 2),
    'utf8',
  );
}

async function main() {
  const checksum = scoreCacheChecksum(PRODUCTS);
  const scores = await readExisting(checksum);
  let todo = PRODUCTS.filter((product) => !scores[product.id] || !Object.keys(scores[product.id]).length);
  if (only) todo = todo.filter((product) => only.has(product.id));
  if (limit) todo = todo.slice(0, limit);
  console.log(`Score cache: ${Object.keys(scores).length}/${PRODUCTS.length} products present, ${todo.length} to score`);
  const started = Date.now();
  for (let index = 0; index < todo.length; index += 1) {
    const product = todo[index];
    const specs = buildAllScoreSpecs(product.category);
    const questions = fitQuestionsFor(specs);
    const productStarted = Date.now();
    try {
      const { answers, usage } = await systemOne({
        state: buildScoreState(product, PRODUCTS),
        questions,
      });
      scores[product.id] = Object.fromEntries(
        specs.map((spec) => [spec.key, normalizeScoreAnswer(spec, answers[spec.key] || {})]),
      );
      await save(scores);
      console.log(`[${String(index + 1).padStart(2, '0')}/${todo.length}] ${product.id} ${product.name}: ${specs.length} rubrics in ${((Date.now() - productStarted) / 1000).toFixed(1)}s (${usage.input_tokens ?? '?'} input tokens)`);
    } catch (error) {
      console.error(`[${index + 1}/${todo.length}] ${product.id} failed: ${error?.message || error}`);
    }
  }
  await save(scores);
  console.log(`Done: ${Object.keys(scores).length}/${PRODUCTS.length} products cached in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.log(OUTPUT);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
