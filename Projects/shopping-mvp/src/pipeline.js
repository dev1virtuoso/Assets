import crypto from 'node:crypto';
import { config } from './config.js';
import { productSummary } from './catalog.js';
import {
  applyHardFilters,
  compileHardConstraints,
  compileSoftPreferences,
  findNearMisses,
  formatTWD,
} from './filters.js';
import { fallbackAnswer, generateAnswer } from './generation.js';
import { systemOne } from './ollama.js';
import { scoreCandidates, verifyHardConstraints } from './scoring.js';
import { extractNeeds, needsSearchQuery } from './slots.js';
import { isPureFeedback, resolveIntentDecision } from './intent.js';
import {
  CATEGORIES,
  HARD_FEATURES,
  MATERIALS,
  SOFT_PREFERENCES,
  TARGET_USERS,
  USE_CASES,
} from './vocab.js';

const STAGE_ORDER = ['intent', 'slots', 'classify', 'clarify', 'filter', 'retrieve', 'rerank', 'verify', 'generate'];

function transcript(history, message) {
  const lines = [];
  for (const item of (history || []).slice(-8)) {
    const role = item.role === 'assistant' ? '助理' : item.role === 'user' ? '使用者' : '系統';
    const content = String(item.content || '').replace(/\s+/g, ' ').slice(0, 500);
    if (content) lines.push(`${role}：${content}`);
  }
  lines.push(`使用者：${message}`);
  return lines.join('\n');
}

function keywordIntent(message) {
  const text = String(message || '');
  if (/(想買|想找|想挑|想入手|想換|推薦|預算|幫我選|幫我挑|有沒有|哪個好|哪款|要買|找一個|需要一個|需要一雙|想找個|在找)/.test(text)) return 0.9;
  if (/(你好|哈囉|嗨|hello|hi\b|謝謝|感謝|再見|退貨|退款|換貨|客服|訂單|物流|出貨|保固|發票|寫一首|詩|天氣|笑話)/i.test(text)) return 0.06;
  return 0.18;
}

function summarizeNeeds(needs) {
  if (!needs) return '尚無需求';
  const parts = [];
  if (needs.category !== 'unknown' && needs.category !== 'other') parts.push(CATEGORIES[needs.category].label);
  else if (needs.category === 'other') parts.push('其他品類');
  if (needs.budgetMax !== null) parts.push(`預算 ≤ ${formatTWD(needs.budgetMax)}`);
  if (needs.origin) parts.push(`${needs.origin}製`);
  if (needs.mustHave.length) parts.push(needs.mustHave.map((key) => HARD_FEATURES[key]?.label).join('、'));
  if (needs.softPreferences.length) parts.push(needs.softPreferences.map((key) => SOFT_PREFERENCES[key]?.label).join('、'));
  if (needs.useCases.length) parts.push(needs.useCases.map((key) => USE_CASES[key]?.label).join('、'));
  if (needs.notMaterials.length) parts.push(`不要${needs.notMaterials.map((key) => MATERIALS[key]?.label).join('、')}`);
  if (needs.notOrigins.length) parts.push(`不要${needs.notOrigins.join('、')}製`);
  return parts.join(' · ') || '只有品類';
}

function sortByRating(ids, productById) {
  return [...ids].sort((a, b) => {
    const productA = productById.get(a);
    const productB = productById.get(b);
    return productB.rating - productA.rating || productA.price - productB.price;
  });
}

function relaxReplies(needs, candidates) {
  const first = candidates[0];
  if (!first) return [];
  const replies = [];
  for (const unmet of first.unmet || []) {
    const key = unmet.key || '';
    if (key === 'budgetMax') replies.push(`把預算提高到 ${first.price} 元`);
    else if (key === 'budgetMin') replies.push('預算下限不限');
    else if (key === 'origin') replies.push('不限產地');
    else if (key === 'not:brand' || key.startsWith('not:brand:')) replies.push('不限品牌');
    else if (key === 'not:origin' || key.startsWith('not:origin:')) replies.push(`可接受${unmet.detail?.replace('產地為', '') || '原產地'}`);
    else if (key.startsWith('not:material:')) replies.push(`可以接受${MATERIALS[key.split(':')[2]]?.label || '這種材質'}`);
    else if (key.startsWith('not:color:') || key === 'colors') replies.push('不限顏色');
    else if (key.startsWith('must:')) replies.push(`不要求${HARD_FEATURES[key.split(':')[1]]?.label || '這項條件'}`);
    else if (key === 'stock') replies.push('數量改買 1 件');
  }
  if (!replies.length) replies.push('預算不限，重新推薦');
  return [...new Set(replies)].slice(0, 3);
}

function budgetQuickReplies(category) {
  const map = {
    laptop: ['預算 30,000 元以內，工作辦公', '預算 45,000 元以內，創作剪輯', '預算不限，先看看'],
    smartphone: ['預算 15,000 元以內，日常使用', '預算 30,000 元以內，攝影拍照', '預算不限，先看看'],
    headphones: ['預算 3,000 元以內，通勤降噪', '預算 8,000 元以內，長續航', '預算不限，先看看'],
    smartwatch: ['預算 8,000 元以內，運動健身', '預算 15,000 元以內，長續航', '預算不限，先看看'],
    tablet: ['預算 12,000 元以內，學生筆記', '預算 20,000 元以內，創作剪輯', '預算不限，先看看'],
  };
  return map[category] || ['2,000 元以內，日常使用', '預算不限，先看看'];
}

function clientEvidence(evaluations = []) {
  return evaluations.map((item) => ({
    key: item.key,
    label: item.label,
    kind: item.kind,
    score5: item.score5,
    normalized: item.normalized,
    confidence: item.confidence,
    weight: item.weight,
    fallback: Boolean(item.fallback),
  }));
}

function clientProduct(candidate, index, mode) {
  const summary = productSummary(candidate);
  return {
    ...summary,
    rank: index + 1,
    finalScore: Number((candidate.finalScore || 0).toFixed(1)),
    exact: mode === 'recommend',
    hardMet: candidate.hardMet,
    unmet: candidate.unmet || [],
    evidence: clientEvidence(candidate.evaluations),
    verification: candidate.verification || null,
    retrievalRanks: candidate.retrievalRanks || null,
  };
}

/**
 * Evidence pipeline:
 * intent (clef noul) -> slots (qwen schema + clef choice) -> clarify rules ->
 * hard filter -> hybrid recall -> soft preference ranking (clef score) ->
 * hard audit (clef noul) -> grounded generation (qwen) -> guard.
 */
export class ShoppingPipeline {
  constructor({ retriever, sessions }) {
    this.retriever = retriever;
    this.sessions = sessions;
    this.products = retriever.products;
  }

  async init() {
    await this.retriever.init();
  }

  async chat({ sessionId, message, onProgress }) {
    const session = await this.sessions.getOrCreate(sessionId);
    const history = session.messages.slice(-8);
    const result = await this.process({
      message,
      history,
      previousNeed: session.need || null,
      clarifyRounds: session.clarifyRounds || 0,
      awaitingClarification: Boolean(session.awaitingClarification),
      generateAnswer: true,
      onProgress,
    });
    session.messages.push({ role: 'user', content: message });
    session.messages.push({ role: 'assistant', content: result.message });
    session.messages = session.messages.slice(-20);
    if (['clarify', 'unsupported', 'clarify_intent'].includes(result.mode)) {
      if (result.decision.needs) session.need = result.decision.needs;
      session.clarifyRounds = (session.clarifyRounds || 0) + 1;
      session.awaitingClarification = true;
    } else if (['recommend', 'no_match'].includes(result.mode)) {
      session.need = result.decision.needs;
      session.clarifyRounds = 0;
      session.awaitingClarification = false;
    } else if (['feedback', 'no_intent'].includes(result.mode)) {
      // Keep the last structured need for context, but do not leave the session
      // waiting for an answer the user never gave. This also stops an unrelated
      // message from priming the next turn as a clarification reply.
      session.awaitingClarification = false;
      session.clarifyRounds = 0;
    }
    await this.sessions.save(session);
    return { ...result, sessionId: session.id };
  }

  /**
   * Stateless core, used by both the web endpoint and the offline evaluator.
   */
  async process({
    message,
    history = [],
    previousNeed = null,
    clarifyRounds = 0,
    awaitingClarification = false,
    generateAnswer: shouldGenerate = true,
    onProgress,
  }) {
    const traceId = crypto.randomUUID();
    const startedAt = Date.now();
    const timings = {};
    const errors = [];
    let needs = null;
    const catalogProducts = this.products;
    const qwenOutput = { extraction: null, generation: null };
    const pureFeedback = isPureFeedback(message);
    let stageIndex = 0;
    const emit = (event) => {
      try {
        onProgress?.({ traceId, ...event });
      } catch {
        // Progress listeners must never break the pipeline.
      }
    };
    const advanceTo = (stage) => {
      const target = STAGE_ORDER.indexOf(stage);
      while (stageIndex < target) {
        emit({ stage: STAGE_ORDER[stageIndex], status: 'skipped' });
        stageIndex += 1;
      }
      if (stageIndex === target) stageIndex += 1;
    };
    const finalize = ({
      mode,
      message: answer = '',
      quickReplies = [],
      products = [],
      clarification = null,
      counts = null,
      query = null,
      retrieval = null,
      verification = null,
      generation = null,
      intent,
    }) => {
      timings.totalMs = Date.now() - startedAt;
      return {
        traceId,
        mode,
        message: answer,
        quickReplies,
        products,
        qwen: qwenOutput,
        decision: {
          traceId,
          mode,
          intent,
          needs,
          hardConstraints: needs ? compileHardConstraints(needs) : [],
          softPreferences: needs ? compileSoftPreferences(needs) : [],
          clarification,
          counts,
          query,
          retrieval,
          verification,
          generation,
          timings: { ...timings },
          errors: [...errors],
          models: { ...config.models },
          qwen: qwenOutput,
          stageOrder: STAGE_ORDER,
        },
      };
    };

    /* 1 ── Shopping intent (clef noul) ------------------------------------ */
    stageIndex = 0;
    emit({ stage: 'intent', status: 'start' });
    const intentStarted = Date.now();
    let intent;
    const conversation = transcript(history, message);
    try {
      const { answers } = await systemOne({
        state: {
          conversation,
          current_user_message: message,
          awaiting_clarification: awaitingClarification,
          previous_shopping_request: previousNeed ? summarizeNeeds(previousNeed) : null,
        },
        questions: {
          shopping_intent: {
            type: 'noul',
            instructions:
              'Is the user expressing, continuing or refining a shopping intent? Answer true when the user wants to buy, find, compare or choose a product, or when they are answering the assistant about an active shopping request. Answer false for greetings, thanks, complaints, feedback about the assistant or a previous recommendation, insults, order/returns/support questions and unrelated chat.',
            criteria: {
              true: 'The user wants to buy, find or narrow down a product.',
              false: 'The user is giving feedback or criticism, insulting the assistant, chatting, asking for support after purchase, or talking about something unrelated to shopping. A bare reaction such as "我不喜歡這" or "我不喜歡你" is feedback, not a shopping request.',
            },
          },
        },
      });
      const probability = Number(answers.shopping_intent?.noul);
      if (!Number.isFinite(probability)) throw new Error('clef noul 沒有回傳機率');
      intent = { probability, usedFallback: false, error: null, threshold: config.thresholds.shoppingIntent };
    } catch (error) {
      const probability = awaitingClarification || previousNeed ? Math.max(keywordIntent(message), 0.2) : keywordIntent(message);
      intent = {
        probability,
        usedFallback: true,
        error: error?.message || 'clef noul 失敗',
        threshold: config.thresholds.shoppingIntent,
      };
      errors.push(`購物意圖判定降級：${intent.error}`);
    }
    timings.intentMs = Date.now() - intentStarted;
    const intentDecision = resolveIntentDecision({
      probability: intent.probability,
      threshold: intent.threshold,
      maybeThreshold: config.thresholds.maybeIntent,
      feedback: pureFeedback,
    });
    intent = {
      ...intent,
      feedbackOverride: pureFeedback,
      effective: intentDecision.effective,
      reason: intentDecision.reason,
      mode: intentDecision.mode,
    };
    const shopping = intentDecision.shopping;
    const maybeShopping = intentDecision.maybe;
    emit({
      stage: 'intent',
      status: intent.usedFallback ? 'fallback' : 'done',
      ms: timings.intentMs,
      summary: pureFeedback
        ? `回饋／情緒訊息（clef ${Math.round(intent.probability * 100)}%，不進入購物）`
        : `購物意圖 ${Math.round(intent.probability * 100)}%（${shopping ? '是' : maybeShopping ? '不確定' : '否'}）`,
    });
    stageIndex = 1;

    if (!shopping) {
      if (pureFeedback) {
        emit({ stage: 'clarify', status: 'done', summary: '收到回饋，不進入購物流程' });
        return finalize({
          mode: 'feedback',
          message: '了解，謝謝你的回饋。如果你想繼續找，可以告訴我你不喜歡的地方（例如價格、外型、功能或品牌），我再幫你重新挑選。',
          quickReplies: [],
          intent,
        });
      }
      if (maybeShopping) {
        emit({ stage: 'clarify', status: 'done', summary: '意圖不確定，先確認' });
        return finalize({
          mode: 'clarify_intent',
          message: '想確認一下：你是在找某個商品嗎？如果是，直接告訴我品類、預算或用途就可以。',
          quickReplies: ['是，我想找商品', '不是，只是聊聊'],
          clarification: { type: 'intent', question: '你是在找某個商品嗎？' },
          intent,
        });
      }
      return finalize({
        mode: 'no_intent',
        message: '我目前主要幫你找科技商品、比較規格與預算。如果你最近想買什麼，可以直接告訴我品類、預算或用途，例如「想找 30,000 元以內的輕便筆電」。',
        quickReplies: ['想找筆電', '想找耳機', '想找智慧手錶'],
        intent,
      });
    }

    /* 2 ── Slots (qwen schema) + controlled choices (clef choice) -------- */
    advanceTo('slots');
    emit({ stage: 'slots', status: 'start' });
    emit({ stage: 'classify', status: 'start' });
    const slotStarted = Date.now();
    let extraction;
    try {
      extraction = await extractNeeds({ message, history, previousNeed });
    } catch (error) {
      // Last-resort guard: extractNeeds already handles model failures, so this
      // only protects against unexpected implementation errors.
      errors.push(`需求抽取失敗：${error?.message || error}`);
      const empty = {
        category: 'unknown', budgetMax: null, budgetMin: null, quantity: 1, origin: null,
        targetUsers: [], mustHave: [], softPreferences: [], useCases: [], styles: [], colors: [],
        notMaterials: [], notOrigins: [], notBrands: [], notColors: [], semanticQuery: '',
      };
      extraction = { needs: empty, extraction: { usedFallback: true, errors: [error?.message] } };
    }
    needs = extraction.needs;
    errors.push(...(extraction.extraction.errors || []));
    const { timings: extractionTimings, classifier, usedFallback } = extraction.extraction;
    const qwenExtraction = extraction.extraction.qwen;
    qwenOutput.extraction = {
      model: config.models.chat,
      raw: qwenExtraction?.raw ?? null,
      parsed: qwenExtraction?.data ?? null,
      timing: qwenExtraction?.timing ?? null,
      usedFallback: Boolean(usedFallback),
      error: qwenExtraction?.error ?? (usedFallback ? extraction.extraction.errors?.[0] || null : null),
    };
    timings.extractionMs = extractionTimings?.extractionMs ?? null;
    timings.classifierMs = extractionTimings?.classifierMs ?? null;
    emit({
      stage: 'slots',
      status: usedFallback ? 'fallback' : 'done',
      ms: timings.extractionMs,
      summary: summarizeNeeds(needs),
    });
    if (classifier) {
      const cat = classifier.category;
      emit({
        stage: 'classify',
        status: 'done',
        ms: timings.classifierMs,
        summary: cat ? `clef-flash：${cat.choice} ${Math.round(cat.probability * 100)}%` : 'clef-flash 無分類結果',
      });
    } else {
      emit({ stage: 'classify', status: 'fallback', ms: timings.classifierMs, summary: 'clef 分類不可用' });
    }
    stageIndex = 3;

    const categoriesQuickReplies = Object.values(CATEGORIES).map((item) => item.label);

    /* 3 ── Clarification policy ------------------------------------------ */
    let clarification = null;
    if (needs.category === 'unknown') {
      clarification = {
        type: 'category',
        question: '你想找哪一類商品？',
        options: categoriesQuickReplies,
      };
      emit({ stage: 'clarify', status: 'done', summary: '缺少品類，先追問' });
      return finalize({
        mode: 'clarify',
        message: '你想找哪一類科技商品？目前有筆電、手機、耳機、智慧手錶與平板，我可以再依照你的預算和用途幫你縮小範圍。',
        quickReplies: categoriesQuickReplies,
        clarification,
        counts: { catalog: catalogProducts.length, afterHardFilter: null, nearMisses: null },
        intent,
      });
    }
    if (needs.category === 'other') {
      clarification = {
        type: 'unsupported_category',
        question: '目前沒有這個品類',
        options: categoriesQuickReplies,
      };
      emit({ stage: 'clarify', status: 'done', summary: '品類不在目前目錄' });
      return finalize({
        mode: 'unsupported',
        message: '目前示範目錄精選的是筆電、手機、耳機、智慧手錶與平板，還沒有你想找的品類。要不要改看其中一類？',
        quickReplies: categoriesQuickReplies,
        clarification,
        counts: { catalog: catalogProducts.length, afterHardFilter: 0, nearMisses: 0 },
        intent,
      });
    }
    const onlyCategory = needs.budgetMax === null
      && needs.budgetMin === null
      && !needs.origin
      && needs.mustHave.length === 0
      && needs.softPreferences.length === 0
      && needs.useCases.length === 0
      && needs.styles.length === 0
      && needs.colors.length === 0
      && needs.targetUsers.length === 0
      && needs.notMaterials.length === 0
      && needs.notOrigins.length === 0
      && needs.notBrands.length === 0
      && needs.notColors.length === 0;
    if (onlyCategory && clarifyRounds < 1) {
      clarification = {
        type: 'budget_use',
        question: '預算大概多少？主要用在什麼情境？',
        options: budgetQuickReplies(needs.category),
      };
      emit({ stage: 'clarify', status: 'done', summary: '需求太寬，先問預算與用途' });
      return finalize({
        mode: 'clarify',
        message: `收到，你想找${CATEGORIES[needs.category].label}。為了不亂推，先確認兩件事：預算大概多少？主要會用在什麼情境（例如通勤、出差、旅行或運動）？`,
        quickReplies: budgetQuickReplies(needs.category),
        clarification,
        counts: { catalog: catalogProducts.length, afterHardFilter: null, nearMisses: null },
        intent,
      });
    }
    emit({ stage: 'clarify', status: 'skipped', summary: '需求已足夠，開始檢索' });
    stageIndex = 4;

    /* 4 ── Hard filtering ------------------------------------------------- */
    const filterStarted = Date.now();
    emit({ stage: 'filter', status: 'start' });
    const { matched } = applyHardFilters(catalogProducts, needs);
    const exact = matched.length > 0;
    const near = exact ? [] : findNearMisses(catalogProducts, needs, { limit: 5 });
    timings.filterMs = Date.now() - filterStarted;
    const pool = exact ? matched : near.map((item) => item.product);
    const poolIds = pool.map((product) => product.id);
    const nearById = new Map(near.map((item) => [item.product.id, item]));
    const counts = {
      catalog: catalogProducts.length,
      afterHardFilter: exact ? matched.length : 0,
      nearMisses: near.length,
    };
    emit({
      stage: 'filter',
      status: 'done',
      ms: timings.filterMs,
      summary: exact
        ? `${catalogProducts.length} 款 → ${matched.length} 款完全符合`
        : `${catalogProducts.length} 款 → 0 款完全符合${near.length ? `，${near.length} 款近似` : ''}`,
    });
    stageIndex = 5;

    if (!pool.length) {
      const state = finalize({
        mode: 'no_match',
        message: '目前沒有完全符合所有條件的商品，也找不到同品類的近似選項。可以試著放寬預算、材質、產地或必要條件，我再幫你重新篩選。',
        quickReplies: needs.quantity > 1 ? ['數量改買 1 件'] : [],
        counts,
        clarification: null,
        verification: { status: 'skipped', results: [], error: null },
        generation: { usedFallback: true, guard: null, error: '沒有候選可生成', timing: null },
        intent,
      });
      return state;
    }

    /* 5 ── Hybrid recall -------------------------------------------------- */
    const query = needsSearchQuery(needs, message);
    const retrieveStarted = Date.now();
    emit({ stage: 'retrieve', status: 'start' });
    const retrieval = await this.retriever.retrieve({ query, allowedIds: poolIds });
    timings.retrievalMs = Date.now() - retrieveStarted;
    let fused = retrieval.fused;
    const fusedWasEmpty = fused.length === 0;
    if (fusedWasEmpty) {
      fused = poolIds.map((id) => ({ id, score: 0, sources: [] }));
    }
    counts.bm25 = retrieval.bm25.length;
    counts.vector = retrieval.vector.length;
    counts.fused = retrieval.fused.length;
    emit({
      stage: 'retrieve',
      status: retrieval.vectorStatus === 'ok' ? 'done' : 'fallback',
      ms: timings.retrievalMs,
      summary: `BM25 ${retrieval.bm25.length} · 向量 ${retrieval.vector.length} · 融合 ${retrieval.fused.length}${fusedWasEmpty ? '（以評分排序補位）' : ''}`,
    });
    stageIndex = 6;

    const productById = this.retriever.productById;
    const bm25Rank = new Map(retrieval.bm25.map((entry, index) => [entry.id, index + 1]));
    const vectorRank = new Map(retrieval.vector.map((entry, index) => [entry.id, index + 1]));
    const fusedById = new Map(fused.map((entry, index) => [entry.id, { entry, rank: index + 1 }]));
    const allowedSet = new Set(poolIds);
    const fusedOrder = fused.map((entry) => entry.id).filter((id) => allowedSet.has(id));
    const fillOrder = sortByRating(poolIds.filter((id) => !fusedOrder.includes(id)), productById);
    const rerankIds = [...new Set([...fusedOrder, ...fillOrder])].slice(0, config.retrieval.rerankK);
    const maxFusion = Math.max(...fused.map((entry) => entry.score), 0);
    const seeds = rerankIds.map((id) => {
      const product = productById.get(id);
      const fusedInfo = fusedById.get(id);
      return {
        ...product,
        hardMet: exact,
        unmet: nearById.get(id)?.unmet || [],
        retrievalRanks: {
          bm25: bm25Rank.get(id) || null,
          vector: vectorRank.get(id) || null,
          fused: fusedInfo?.rank || null,
          fusionScore: fusedInfo?.entry.score || 0,
        },
      };
    });

    /* 6 ── Soft preference rerank (clef score) ---------------------------- */
    const rerankStarted = Date.now();
    emit({ stage: 'rerank', status: 'start' });
    const scored = await scoreCandidates({
      candidates: seeds,
      needs,
      concurrency: 1,
      products: catalogProducts,
      onCandidate: ({ completed, total }) => {
        if (completed === total || completed === 1) {
          emit({ stage: 'rerank', status: 'progress', summary: `clef score ${completed}/${total} 款` });
        }
      },
    });
    for (const candidate of scored) {
      if (candidate.scoringError) errors.push(`clef score 降級（${candidate.id}）：${candidate.scoringError}`);
      const fusionNorm = maxFusion > 0 ? (candidate.retrievalRanks.fusionScore || 0) / maxFusion : 0;
      const quality = candidate.rating / 5;
      const final = candidate.preferenceScore !== null
        ? 0.55 * candidate.preferenceScore + 0.25 * Math.min(1, fusionNorm) + 0.2 * quality
        : 0.65 * Math.min(1, fusionNorm) + 0.35 * quality;
      candidate.finalScore = Math.min(100, Math.max(0, final * 100));
    }
    scored.sort((a, b) => {
      if (!exact) {
        const unmetDiff = (a.unmet?.length || 0) - (b.unmet?.length || 0);
        if (unmetDiff !== 0) return unmetDiff;
      }
      return b.finalScore - a.finalScore || b.rating - a.rating || a.price - b.price;
    });
    const finalists = scored.slice(0, config.retrieval.finalK);
    counts.reranked = scored.length;
    counts.finalists = finalists.length;
    timings.rerankMs = Date.now() - rerankStarted;
    emit({
      stage: 'rerank',
      status: scored.some((candidate) => candidate.scoringError) ? 'fallback' : 'done',
      ms: timings.rerankMs,
      summary: `${scored.length} 款進入重排 · Top ${finalists.length} 定稿${finalists[0] ? ` · ${finalists[0].name}` : ''}`,
    });
    stageIndex = 7;

    /* 7 ── Hard-constraint audit (clef noul) ------------------------------ */
    let verification = { status: 'skipped', results: [], error: null };
    if (exact) {
      const verifyStarted = Date.now();
      emit({ stage: 'verify', status: 'start' });
      const audit = await verifyHardConstraints({
        candidates: finalists,
        needs,
        compileHardConstraints,
      });
      timings.verificationMs = Date.now() - verifyStarted;
      if (audit.error) {
        verification = { status: 'fallback', results: [], error: audit.error };
        errors.push(`硬約束覆核降級：${audit.error}`);
        emit({ stage: 'verify', status: 'fallback', ms: timings.verificationMs, summary: 'clef 覆核不可用，保留規則過濾' });
      } else {
        verification = { status: 'done', results: audit.results, error: null };
        const probabilities = audit.results.map((item) => item.probability).filter((value) => Number.isFinite(value));
        const min = probabilities.length ? Math.min(...probabilities) : null;
        const warnings = audit.results.filter((item) => item.probability !== null && item.probability < 0.5).length;
        emit({
          stage: 'verify',
          status: warnings ? 'warning' : 'done',
          ms: timings.verificationMs,
          summary: warnings ? `clef 覆核 ${warnings} 款偏低` : `clef 覆核 ${audit.results.length} 款通過${min !== null ? `（最低 ${Math.round(min * 100)}%）` : ''}`,
        });
      }
      for (const candidate of finalists) {
        const result = audit.results.find((item) => item.id === candidate.id);
        candidate.verification = result
          ? { probability: result.probability, passed: result.passed }
          : { probability: null, passed: null };
      }
    } else {
      emit({ stage: 'verify', status: 'skipped', summary: '近似選項不做完全符合覆核' });
    }
    stageIndex = 8;

    /* 8 ── Grounded generation (qwen) ------------------------------------- */
    const generateStarted = Date.now();
    emit({ stage: 'generate', status: 'start' });
    let generation;
    if (shouldGenerate) {
      generation = await generateAnswer({
        needs,
        mode: exact ? 'recommend' : 'no_match',
        candidates: finalists,
        hardConstraints: compileHardConstraints(needs),
        softPreferences: compileSoftPreferences(needs),
        latestMessage: message,
        catalogProducts,
      });
      qwenOutput.generation = {
        called: true,
        model: config.models.chat,
        raw: generation.raw ?? null,
        parsed: generation.parsed ?? null,
        answer: generation.parsed?.answer ?? null,
        usedFallback: generation.usedFallback,
        guard: generation.guard,
        error: generation.error,
        timing: generation.timing,
      };
      timings.generationMs = Date.now() - generateStarted;
      if (generation.error) errors.push(`生成降級：${generation.error}`);
      emit({
        stage: 'generate',
        status: generation.usedFallback ? 'fallback' : 'done',
        ms: timings.generationMs,
        summary: generation.usedFallback ? '使用證據化模板' : 'qwen3.5:9b 生成＋證據檢查通過',
      });
    } else {
      timings.generationMs = 0;
      generation = { message: '', usedFallback: false, guard: null, timing: null, error: null };
      qwenOutput.generation = { called: false, model: config.models.chat, raw: null, parsed: null, usedFallback: false, guard: null, error: null, timing: null };
      emit({ stage: 'generate', status: 'skipped', summary: '離線評估模式，不生成文案' });
    }
    stageIndex = 9;

    const products = finalists.map((candidate, index) => clientProduct(candidate, index, exact ? 'recommend' : 'no_match'));
    return finalize({
      mode: exact ? 'recommend' : 'no_match',
      message: shouldGenerate ? generation.message : '',
      quickReplies: exact ? [] : relaxReplies(needs, finalists),
      products,
      clarification,
      counts,
      query,
      retrieval: {
        vectorStatus: retrieval.vectorStatus,
        vectorError: retrieval.dense?.error || retrieval.vectorError || null,
        bm25Top: retrieval.bm25.slice(0, 10),
        vectorTop: retrieval.vector.slice(0, 10),
        fusedTop: retrieval.fused.slice(0, 10),
      },
      verification,
      generation: {
        usedFallback: generation.usedFallback,
        guard: generation.guard,
        error: generation.error,
        timing: generation.timing,
      },
      intent,
    });
  }
}

export { STAGE_ORDER };
