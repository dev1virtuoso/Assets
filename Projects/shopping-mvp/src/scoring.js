import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { config } from './config.js';
import { PRODUCTS } from './catalog.js';
import { systemOne } from './ollama.js';
import {
  CATEGORIES,
  FIT_LEVELS,
  SOFT_PREFERENCES,
  STYLES,
  TARGET_USERS,
  USE_CASES,
} from './vocab.js';

/**
 * Turn soft preferences into clef `score` questions. Each question is a rubric
 * from low to high; clef returns a probability-weighted level.
 */
export function buildScoreSpecs(needs, { includeAllStyles = false } = {}) {
  const categoryLabel = CATEGORIES[needs.category]?.label || '';
  const specs = [];
  for (const key of needs.softPreferences) {
    const item = SOFT_PREFERENCES[key];
    if (!item) continue;
    specs.push({
      key: `soft_${key}`,
      sourceKey: key,
      kind: 'soft_preference',
      label: item.label,
      weight: 1,
      instruction: `${item.instruction} The product category is ${categoryLabel}. Judge this product only from the structured evidence supplied.`,
      criteria: item.levels,
    });
  }
  for (const key of needs.useCases) {
    const item = USE_CASES[key];
    if (!item) continue;
    specs.push({
      key: `use_${key}`,
      sourceKey: key,
      kind: 'use_case',
      label: `用途：${item.label}`,
      weight: 0.75,
      instruction: `${item.instruction} The product category is ${categoryLabel}. Judge this product only from the structured evidence supplied.`,
      criteria: FIT_LEVELS,
    });
  }
  for (const key of needs.styles) {
    const label = STYLES[key];
    if (!label) continue;
    // Avoid double-counting when the same concept was already captured as a
    // soft preference (e.g. "商務" appears in both slots).
    if (!includeAllStyles && needs.softPreferences.includes(key)) continue;
    specs.push({
      key: `style_${key}`,
      sourceKey: key,
      kind: 'style',
      label: `風格：${label}`,
      weight: 0.55,
      instruction: `How well does this product match the preferred style "${label}"? The product category is ${categoryLabel}. Judge only from the structured evidence.`,
      criteria: FIT_LEVELS,
    });
  }
  for (const key of needs.targetUsers) {
    const label = TARGET_USERS[key]?.label;
    if (!label) continue;
    specs.push({
      key: `target_${key}`,
      sourceKey: key,
      kind: 'target_user',
      label: `對象：${label}`,
      weight: 0.65,
      instruction: `How suitable is this product for the target user group "${label}"? The product category is ${categoryLabel}. Judge only from the structured evidence, including the listed target users.`,
      criteria: FIT_LEVELS,
    });
  }
  return specs;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function priceContext(category, products = PRODUCTS) {
  const prices = products.filter((product) => product.category === category).map((product) => product.price);
  return {
    category: CATEGORIES[category]?.label || category,
    currency: 'TWD',
    median_price: median(prices),
    min_price: prices.length ? Math.min(...prices) : null,
    max_price: prices.length ? Math.max(...prices) : null,
  };
}

function productEvidence(product) {
  return {
    id: product.id,
    name: product.name,
    brand: product.brand,
    category: product.categoryLabel,
    price: product.price,
    original_price: product.originalPrice,
    promo: product.promo,
    stock: product.stock,
    origin: product.origin,
    rating: product.rating,
    review_count: product.reviewCount,
    weight_g: product.weight_g,
    materials: product.materialLabels,
    colors: product.colorLabels,
    features: product.featureLabels,
    target_users: product.targetUserLabels,
    use_cases: product.useCaseLabels,
    styles: product.styleLabels,
    warranty_months: product.warrantyMonths,
    specs: product.specs,
    description: product.description,
  };
}

export function fitQuestionsFor(specs) {
  return Object.fromEntries(
    specs.map((spec) => [
      spec.key,
      {
        type: 'score',
        instructions: spec.instruction,
        criteria: spec.criteria,
      },
    ]),
  );
}

export function buildScoreState(product, products = PRODUCTS) {
  return {
    task: 'Score this single product against each rubric.',
    product: productEvidence(product),
    price_context: priceContext(product.category, products),
  };
}

export function buildAllScoreSpecs(category) {
  return buildScoreSpecs(
    {
      category,
      softPreferences: Object.keys(SOFT_PREFERENCES),
      useCases: Object.keys(USE_CASES),
      styles: Object.keys(STYLES),
      targetUsers: Object.keys(TARGET_USERS),
    },
    { includeAllStyles: true },
  );
}

export function scoreCacheChecksum(products = PRODUCTS) {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify({
      version: 1,
      model: config.models.decision,
      products: products.map((product) => productEvidence(product)),
    }))
    .digest('hex');
}

const cachePromises = new Map();

export async function loadScoreCache(products = PRODUCTS) {
  const checksum = scoreCacheChecksum(products);
  if (cachePromises.has(checksum)) return cachePromises.get(checksum);
  const promise = (async () => {
    try {
      const cached = JSON.parse(await fs.readFile(config.data.scoreCache, 'utf8'));
      if (cached.version === 1 && cached.model === config.models.decision && cached.checksum === checksum && cached.scores) {
        return cached.scores;
      }
    } catch {
      // Cache is optional; live clef scoring still works.
    }
    return {};
  })();
  cachePromises.set(checksum, promise);
  return promise;
}

export function normalizeScoreAnswer(spec, answer) {
  const rawScore = Number(answer?.score);
  const levels = spec.criteria.length;
  const normalized = Number.isFinite(rawScore) ? Math.max(0, Math.min(1, rawScore / (levels - 1))) : 0.5;
  return {
    rawScore: Number.isFinite(rawScore) ? rawScore : null,
    normalized: Number(normalized.toFixed(4)),
    confidence: Number.isFinite(Number(answer?.confidence)) ? Number(Number(answer.confidence).toFixed(4)) : null,
  };
}

function evaluationsFromScores(specs, scoreMap) {
  return specs.map((spec) => {
    const cached = scoreMap[spec.key];
    const normalized = cached ? cached.normalized : 0.5;
    const rawScore = cached ? cached.rawScore : null;
    return {
      key: spec.key,
      sourceKey: spec.sourceKey,
      kind: spec.kind,
      label: spec.label,
      weight: spec.weight,
      rawScore,
      score5: rawScore !== null && rawScore !== undefined ? Number(rawScore.toFixed(2)) : null,
      normalized,
      confidence: cached?.confidence ?? null,
      probabilities: null,
      levelLabels: spec.criteria,
      cached: Boolean(cached),
      fallback: !cached,
    };
  });
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Score every candidate on every soft preference with clef-flash. Product
 * evidence is passed structurally (never as a free-form sales pitch) so the
 * verdicts stay tied to the catalogue facts.
 */
export async function scoreCandidates({ candidates, needs, concurrency = 3, onCandidate, products = PRODUCTS }) {
  const specs = buildScoreSpecs(needs);
  if (!specs.length) {
    return candidates.map((candidate) => ({
      ...candidate,
      evaluations: [],
      preferenceScore: null,
      preferenceWeight: 0,
      scoringError: null,
    }));
  }
  const questions = fitQuestionsFor(specs);
  const scoreCache = await loadScoreCache(products);
  let completed = 0;

  return mapLimit(candidates, concurrency, async (candidate) => {
    const cachedProductScores = scoreCache[candidate.id];
    if (cachedProductScores && specs.every((spec) => cachedProductScores[spec.key])) {
      const evaluations = evaluationsFromScores(specs, cachedProductScores);
      const totalWeight = evaluations.reduce((sum, item) => sum + item.weight, 0);
      const preferenceScore = evaluations.reduce((sum, item) => sum + item.normalized * item.weight, 0) / totalWeight;
      completed += 1;
      onCandidate?.({ candidate, completed, total: candidates.length });
      return {
        ...candidate,
        evaluations,
        preferenceScore: Number(preferenceScore.toFixed(4)),
        preferenceWeight: totalWeight,
        scoringError: null,
        scoringSource: 'cache',
      };
    }
    try {
      const { answers } = await systemOne({
        state: buildScoreState(candidate, products),
        questions,
      });
      const evaluations = specs.map((spec) => {
        const answer = answers[spec.key] || {};
        const normalized = normalizeScoreAnswer(spec, answer);
        return {
          key: spec.key,
          sourceKey: spec.sourceKey,
          kind: spec.kind,
          label: spec.label,
          weight: spec.weight,
          rawScore: normalized.rawScore,
          score5: normalized.rawScore !== null ? Number(normalized.rawScore.toFixed(2)) : null,
          normalized: normalized.normalized,
          confidence: normalized.confidence,
          probabilities: answer.probabilities || null,
          levelLabels: spec.criteria,
          cached: false,
        };
      });
      const totalWeight = evaluations.reduce((sum, item) => sum + item.weight, 0);
      const preferenceScore = evaluations.reduce((sum, item) => sum + item.normalized * item.weight, 0) / totalWeight;
      completed += 1;
      onCandidate?.({ candidate, completed, total: candidates.length });
      return {
        ...candidate,
        evaluations,
        preferenceScore: Number(preferenceScore.toFixed(4)),
        preferenceWeight: totalWeight,
        scoringError: null,
        scoringSource: 'live',
      };
    } catch (error) {
      completed += 1;
      onCandidate?.({ candidate, completed, total: candidates.length, error });
      return {
        ...candidate,
        evaluations: specs.map((spec) => ({
          key: spec.key,
          sourceKey: spec.sourceKey,
          kind: spec.kind,
          label: spec.label,
          weight: spec.weight,
          rawScore: null,
          score5: null,
          normalized: 0.5,
          confidence: null,
          probabilities: null,
          levelLabels: spec.criteria,
          fallback: true,
        })),
        preferenceScore: 0.5,
        preferenceWeight: specs.reduce((sum, spec) => sum + spec.weight, 0),
        scoringError: error?.message || 'clef score 失敗',
        scoringSource: 'fallback',
      };
    }
  });
}

/** clef `noul` audit of the finalists against the exact hard constraints. */
export async function verifyHardConstraints({ candidates, needs, compileHardConstraints }) {
  if (!candidates.length) return { results: [], error: null };
  const constraints = compileHardConstraints(needs);
  if (!constraints.length) {
    return {
      results: candidates.map((candidate) => ({ id: candidate.id, probability: 1, passed: true })),
      error: null,
    };
  }
  const questions = {};
  for (const candidate of candidates) {
    questions[`candidate_${candidate.id.replace(/[^a-zA-Z0-9_]/g, '_')}`] = {
      type: 'noul',
      instructions: `Does the candidate "${candidate.name}" (id ${candidate.id}) satisfy every hard constraint in required_hard_constraints? Check category, price range, stock, origin, required features, exclusions and colour. All facts needed are in the state; if a fact is absent, do not assume it.`,
      criteria: {
        true: 'The candidate satisfies every listed hard constraint.',
        false: 'The candidate fails at least one listed hard constraint or a required fact is missing.',
      },
    };
  }
  try {
    const { answers } = await systemOne({
      state: {
        required_hard_constraints: constraints.map((constraint) => ({
          label: constraint.label,
          value: constraint.value,
          kind: constraint.kind,
        })),
        candidates: candidates.map((candidate) => ({
          id: candidate.id,
          name: candidate.name,
          brand: candidate.brand,
          category: candidate.categoryLabel,
          price: candidate.price,
          stock: candidate.stock,
          origin: candidate.origin,
          features: candidate.featureLabels,
          materials: candidate.materialLabels,
          colors: candidate.colorLabels,
          quantity_needed: needs.quantity,
        })),
      },
      questions,
    });
    const results = candidates.map((candidate) => {
      const answer = answers[`candidate_${candidate.id.replace(/[^a-zA-Z0-9_]/g, '_')}`] || {};
      const probability = Number.isFinite(Number(answer.noul)) ? Number(answer.noul) : null;
      return { id: candidate.id, probability, passed: probability !== null ? probability >= 0.5 : null };
    });
    return { results, error: null };
  } catch (error) {
    return { results: [], error: error?.message || 'clef noul 覆核失敗' };
  }
}
