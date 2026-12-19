import test from 'node:test';
import assert from 'node:assert/strict';
import { isPureFeedback, resolveIntentDecision } from '../src/intent.js';

test('pure feedback and insults are detected without blocking concrete refinements', () => {
  for (const message of ['我不喜歡這', '我不喜歡你', '不喜歡', '我不喜歡這款平板', '太貴了', '不好看', '不要這款']) {
    assert.equal(isPureFeedback(message), true, message);
  }
  for (const message of ['我不喜歡黑色，想要白色', '太貴了，有便宜一點的嗎', '不要這款，要別台', '2,000 元以內，日常通勤', '想買平板']) {
    assert.equal(isPureFeedback(message), false, message);
  }
});

test('a low intent probability is never upgraded just because a clarification is pending', () => {
  const decision = resolveIntentDecision({ probability: 0.17, threshold: 0.55, maybeThreshold: 0.32, feedback: false });
  assert.equal(decision.shopping, false);
  assert.equal(decision.effective, false);
  assert.equal(decision.mode, 'no_intent');
  assert.equal(decision.reason, 'below_threshold');
});

test('pure feedback is routed to feedback mode even when clef probability is high', () => {
  const decision = resolveIntentDecision({ probability: 0.64, threshold: 0.55, maybeThreshold: 0.32, feedback: true });
  assert.equal(decision.shopping, false);
  assert.equal(decision.mode, 'feedback');
  assert.equal(decision.reason, 'feedback');
});

test('normal intent thresholds remain unchanged', () => {
  assert.equal(resolveIntentDecision({ probability: 0.75 }).mode, 'shopping');
  assert.equal(resolveIntentDecision({ probability: 0.4 }).mode, 'clarify_intent');
  assert.equal(resolveIntentDecision({ probability: 0.1 }).mode, 'no_intent');
  assert.equal(resolveIntentDecision({ probability: Number.NaN }).mode, 'no_intent');
});
