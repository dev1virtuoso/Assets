/**
 * Intent gating helpers.
 *
 * clef-flash is good at detecting shopping requests, but in an active shopping
 * session it can also read emotional feedback such as "我不喜歡這" as a
 * refinement. Those messages must not trigger a clarification loop or a new
 * recommendation. A small deterministic guard handles only pure feedback and
 * leaves concrete refinements (e.g. "我不喜歡黑色，想要白色") untouched.
 */

const PURE_FEEDBACK_PATTERNS = [
  // 我不喜歡這 / 我不喜歡你 / 不喜歡這款平板
  /^(?:我)?(?:真的|有點|很|超|好)?(?:不喜歡|不愛|討厭)(?:這|那|你|妳|它|他|她|這個|那個|這裡|那邊|這款|那款|這台|那台|這些|那些|這東西|這產品)?(?:款|台|個|支|副|些|東西|產品|款式)?(?:平板|手機|筆電|耳機|手錶|商品|東西|產品)?(?:了|啦|啊|耶|喔|吧)?$/u,
  // 太貴了 / 好貴
  /^(?:我)?(?:覺得|感覺)?(?:太|好|很|有點|超|滿)?貴(?:了|啦|啊|耶|吧)?$/u,
  // 不好 / 不好看 / 你不適合 / 這很爛
  /^(?:我)?(?:覺得|感覺)?(?:你|妳|這|那|它|他|她|這個|那個|這款|那款)?(?:真的|有點|很|超|好|太)?(?:不好|不行|不適合|不怎麼樣|不好看|很難看|難看|討厭|很爛|爛|差|糟|醜|不優|不喜歡)(?:看|用|戴|了|啦|啊|耶|吧|喔)*$/u,
  // 不要這款 / 不想要這台了
  /^(?:我)?(?:不要|不想要|不想買)(?:這|那)(?:款|台|個|支|副|些)?(?:平板|手機|筆電|耳機|手錶|商品|東西|產品)?(?:了)?$/u,
];

/** True only for short, self-contained negative feedback / insults. */
export function isPureFeedback(message) {
  const text = String(message ?? '')
    .normalize('NFKC')
    .trim()
    .replace(/[\s\p{P}\p{S}]+$/gu, '');
  if (!text) return false;
  return PURE_FEEDBACK_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * The single place that decides whether a message enters the shopping flow.
 * There is deliberately NO "awaiting clarification" discount: a 17% intent is
 * not a shopping intent just because the assistant asked a follow-up question.
 */
export function resolveIntentDecision({
  probability,
  threshold = 0.55,
  maybeThreshold = 0.32,
  feedback = false,
}) {
  if (feedback) {
    return { shopping: false, maybe: false, mode: 'feedback', effective: false, reason: 'feedback' };
  }
  if (!Number.isFinite(probability)) {
    return { shopping: false, maybe: false, mode: 'no_intent', effective: false, reason: 'missing_probability' };
  }
  if (probability >= threshold) {
    return { shopping: true, maybe: false, mode: 'shopping', effective: true, reason: 'above_threshold' };
  }
  if (probability >= maybeThreshold) {
    return { shopping: false, maybe: true, mode: 'clarify_intent', effective: false, reason: 'uncertain' };
  }
  return { shopping: false, maybe: false, mode: 'no_intent', effective: false, reason: 'below_threshold' };
}
