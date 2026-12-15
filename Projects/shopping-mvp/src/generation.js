import { config } from './config.js';
import { chatJson } from './ollama.js';
import { formatTWD } from './filters.js';

export const ANSWER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    answer: { type: 'string' },
  },
  required: ['answer'],
};

const GENERATION_SYSTEM_PROMPT = `你是 Shopping MVP 的購物顧問。只根據訊息中的 final_candidates，寫 2–3 句、約 70–130 字的繁體中文推薦。
1. 不得提及候選以外的商品、品牌、規格、價格、庫存、促銷或功能；數字只能照抄。
2. 先給結論，再說明第 1 名最適合的原因，並和第 2、3 名做一個具體比較，只能引用 hard_met、unmet、價格、庫存、促銷與 soft_evidence。
3. exact_match=false 時，第一句必須是「目前沒有完全符合所有條件的商品」，再說明最接近者與其 unmet；不得說它都符合硬條件。
4. exact_match=true 時，所有候選都符合硬條件，直接推薦；即使只有 1 款，也不可出現「沒有完全符合」「尚未符合」「最接近的選項」。
5. final_candidates 的數量是 candidate_count；若提到「幾款」，必須與 candidate_count 一致，不可多算。
6. 所有 final_candidates 都符合硬條件；除了排名之外，不要暗示「只有一款」符合，也不要說「唯一符合」。
7. 不要列表、markdown、表情符號、提問，也不要提到模型或系統流程。只輸出 {"answer":"..."}。`;

function bestEvidence(evaluations = []) {
  return [...evaluations]
    .filter((item) => item.score5 !== null && item.score5 !== undefined)
    .sort((a, b) => b.normalized - a.normalized || b.weight - a.weight)
    .slice(0, 3);
}

export function candidateForGeneration(candidate, rank) {
  const evidence = bestEvidence(candidate.evaluations);
  return {
    rank,
    id: candidate.id,
    name: candidate.name,
    brand: candidate.brand,
    category: candidate.categoryLabel,
    price: formatTWD(candidate.price),
    price_number: candidate.price,
    promo: candidate.promo,
    stock: candidate.stock,
    origin: candidate.origin,
    material: candidate.materialLabels.join('、'),
    weight_g: candidate.weight_g,
    rating: candidate.rating,
    key_specs: candidate.specs,
    features: candidate.featureLabels,
    hard_met: candidate.hardMet,
    unmet: (candidate.unmet || []).map((item) => `${item.label}：${item.detail}`),
    soft_evidence: evidence.map((item) => ({
      preference: item.label,
      score_out_of_5: item.score5,
      confidence: item.confidence,
    })),
    verification: candidate.verification
      ? { clef_noul_probability: candidate.verification.probability }
      : null,
    final_score_0_100: candidate.finalScore,
  };
}

export function fallbackAnswer({ mode, candidates, needs }) {
  if (!candidates.length) return '目前找不到符合的商品，可以試著調整預算或條件。';
  if (mode === 'no_match') {
    const first = candidates[0];
    const missing = (first.unmet || [])
      .map((item) => item.detail || `${item.label}尚未符合`)
      .join('；');
    return `目前沒有完全符合所有條件的商品。最接近的是「${first.brand} ${first.name}」（${formatTWD(first.price)}，現貨 ${first.stock} 件），但它尚未符合：${missing}。若你願意放寬其中一項，我可以再幫你重新篩選。`;
  }
  const first = candidates[0];
  const evidence = bestEvidence(first.evaluations);
  const firstLabels = new Set(evidence.map((item) => item.label));
  let text = `綜合你的條件，我最推薦「${first.brand} ${first.name}」（${formatTWD(first.price)}，現貨 ${first.stock} 件）`;
  if (evidence.length) {
    text += `，其中${evidence.slice(0, 2).map((item) => `「${item.label}」${item.score5}/5`).join('、')}`;
  }
  text += '。';
  const second = candidates[1];
  if (second) {
    const secondEvidence = bestEvidence(second.evaluations).find((item) => !firstLabels.has(item.label))
      || bestEvidence(second.evaluations)[0];
    text += `「${second.brand} ${second.name}」（${formatTWD(second.price)}）`;
    text += secondEvidence
      ? `在「${secondEvidence.label}」上為 ${secondEvidence.score5}/5，可依你的優先順序取捨。`
      : '提供了不同取向，可依你的優先順序取捨。';
  }
  text += candidates.length > 1
    ? `這 ${candidates.length} 款都符合你列出的硬條件。`
    : '這款符合你列出的硬條件。';
  return text;
}

/**
 * Guard against the two failure modes that matter for this product: inventing a
 * product outside the retrieved evidence and inventing a price/stock number.
 */
export function guardAnswer({ answer, candidates, needs, mode, catalogProducts = [] }) {
  if (!answer || typeof answer !== 'string' || answer.trim().length < 12) {
    return { ok: false, reason: 'empty_or_too_short' };
  }
  const text = answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  const allowedBrands = new Set(candidates.map((candidate) => candidate.brand.toLowerCase()));
  const knownBrands = new Set([
    ...catalogProducts.map((product) => product.brand),
    ...candidates.map((candidate) => candidate.brand),
  ]);
  for (const brand of knownBrands) {
    if (!allowedBrands.has(brand.toLowerCase())) {
      const pattern = new RegExp(`(^|[^a-zA-Z])${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-zA-Z]|$)`, 'i');
      if (pattern.test(text)) return { ok: false, reason: `other_brand:${brand}` };
    }
  }
  const allowedNames = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  for (const product of catalogProducts) {
    if (allowedNames.has(product.id)) continue;
    if (product.name.length >= 4 && text.toLowerCase().includes(product.name.toLowerCase())) {
      return { ok: false, reason: `other_product:${product.id}` };
    }
  }
  const allowedAmounts = new Set();
  for (const candidate of candidates) {
    allowedAmounts.add(Number(candidate.price));
    if (candidate.originalPrice) allowedAmounts.add(Number(candidate.originalPrice));
  }
  if (needs.budgetMax !== null) allowedAmounts.add(Number(needs.budgetMax));
  if (needs.budgetMin !== null) allowedAmounts.add(Number(needs.budgetMin));
  let match;
  for (const amountPattern of [/(?:NT\$|＄|\$)\s*([\d][\d,]*)/g, /([\d][\d,]*)\s*(?:元|塊)/g]) {
    while ((match = amountPattern.exec(text))) {
      const amount = Number(match[1].replace(/,/g, ''));
      if (!allowedAmounts.has(amount)) return { ok: false, reason: `unknown_amount:${amount}` };
    }
  }
  const stockPattern = /現貨\s*(\d+)\s*件/g;
  while ((match = stockPattern.exec(text))) {
    const stock = Number(match[1]);
    if (!candidates.some((candidate) => candidate.stock === stock)) {
      return { ok: false, reason: `unknown_stock:${stock}` };
    }
  }
  const chineseNumbers = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const countPattern = /([0-9]+|[一二兩三四五六七八九十]+)\s*(?:款|個選項|項商品)/g;
  while ((match = countPattern.exec(text))) {
    const rawCount = match[1];
    const count = /^\d+$/.test(rawCount) ? Number(rawCount) : chineseNumbers[rawCount];
    if (Number.isFinite(count) && count > candidates.length) {
      return { ok: false, reason: `candidate_count_mismatch:${count}>${candidates.length}` };
    }
  }
  if (mode === 'recommend' && /(目前沒有|沒有完全符合|尚未符合|未完全符合|最接近的選項)/.test(text)) {
    return { ok: false, reason: 'recommend_used_no_match_language' };
  }
  if (candidates.length !== 1 && /(?:唯一|只有(?:這)?一?款|僅有(?:這)?一?款|僅\s*1\s*款).{0,6}(?:符合|通過|滿足|合格)/.test(text)) {
    return { ok: false, reason: 'false_uniqueness_claim' };
  }
  if (mode === 'no_match' && /(?:都|全部)符合(?:你的|您的)?硬條件/.test(text)) {
    return { ok: false, reason: 'near_match_claimed_full_compliance' };
  }
  if (mode === 'no_match' && !/沒有.*符合|無.*符合|尚未符合/.test(text)) {
    return { ok: false, reason: 'missing_no_exact_match_disclosure' };
  }
  return { ok: true, text };
}

export async function generateAnswer({ needs, mode, candidates, hardConstraints, softPreferences, latestMessage, catalogProducts = [] }) {
  const evidence = {
    shopper_request: {
      hard_constraints: hardConstraints,
      soft_preferences: softPreferences,
      latest_message: latestMessage,
    },
    exact_match: mode === 'recommend',
    candidate_count: candidates.length,
    final_candidates: candidates.map((candidate, index) => candidateForGeneration(candidate, index + 1)),
  };
  try {
    const result = await chatJson({
      messages: [
        { role: 'system', content: GENERATION_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(evidence) },
      ],
      schema: ANSWER_SCHEMA,
      temperature: 0.35,
      maxTokens: config.generation.maxTokens,
      timeoutMs: config.generation.timeoutMs,
      numCtx: 8192,
    });
    const answer = String(result.data.answer || '').trim();
    const guard = guardAnswer({ answer, candidates, needs, mode, catalogProducts });
    if (guard.ok) {
      return {
        message: guard.text,
        usedFallback: false,
        guard,
        timing: result.timing,
        error: null,
        raw: result.raw,
        parsed: result.data,
        model: config.models.chat,
      };
    }
    return {
      message: fallbackAnswer({ mode, candidates, needs }),
      usedFallback: true,
      guard,
      timing: result.timing,
      error: `生成內容未通過證據檢查（${guard.reason}）`,
      raw: result.raw,
      parsed: result.data,
      model: config.models.chat,
    };
  } catch (error) {
    return {
      message: fallbackAnswer({ mode, candidates, needs }),
      usedFallback: true,
      guard: null,
      timing: null,
      error: error?.message || '生成失敗',
      raw: null,
      parsed: null,
      model: config.models.chat,
    };
  }
}
