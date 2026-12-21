/* Shopping MVP — client-side UI for the tech shopping decision MVP. No build step. */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const CATEGORY_META = {
  laptop: { label: '筆電', tone: '#dce3ea', accent: '#31536a' },
  smartphone: { label: '手機', tone: '#f1ded5', accent: '#9a4a2f' },
  headphones: { label: '耳機', tone: '#ded9ef', accent: '#55447a' },
  smartwatch: { label: '智慧手錶', tone: '#dde7df', accent: '#356046' },
  tablet: { label: '平板', tone: '#efe3c8', accent: '#7a5f22' },
  non_shopping: { label: '非購物', tone: '#e9e5dc', accent: '#6e675b' },
};

const MODE_META = {
  recommend: { label: '已推薦', className: 'mode-badge--recommend' },
  no_match: { label: '無完全匹配', className: 'mode-badge--no_match' },
  clarify: { label: '需要澄清', className: 'mode-badge--clarify' },
  clarify_intent: { label: '確認意圖', className: 'mode-badge--clarify_intent' },
  no_intent: { label: '非購物對話', className: 'mode-badge--no_intent' },
  unsupported: { label: '未支援品類', className: 'mode-badge--unsupported' },
  feedback: { label: '回饋', className: 'mode-badge--feedback' },
};

const STAGES = [
  { key: 'intent', label: '購物意圖', hint: 'clef-flash noul' },
  { key: 'slots', label: '需求槽位', hint: 'qwen3.5:9b · JSON Schema' },
  { key: 'classify', label: '受控分類', hint: 'clef-flash choice' },
  { key: 'clarify', label: '澄清判斷', hint: '規則 + 閾值' },
  { key: 'filter', label: '硬約束過濾', hint: '結構化資料庫' },
  { key: 'retrieve', label: '混合召回', hint: 'BM25 + 向量 · RRF' },
  { key: 'rerank', label: '軟偏好重排', hint: 'clef-flash score' },
  { key: 'verify', label: '硬約束覆核', hint: 'clef-flash noul' },
  { key: 'generate', label: '證據化生成', hint: 'qwen3.5:9b + guard' },
];

const STAGE_LABELS = Object.fromEntries(STAGES.map((stage) => [stage.key, stage.label]));

const ICONS = {
  laptop: `
    <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="26" y="28" width="68" height="46" rx="7"/>
      <path d="M14 84h92l-5 8H19z"/>
      <path d="M50 82h20" opacity=".5"/>
      <path d="M38 40h18M38 48h28" opacity=".32"/>
    </svg>`,
  smartphone: `
    <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="39" y="16" width="42" height="88" rx="11"/>
      <path d="M53 27h14" opacity=".45"/>
      <path d="M55 93h10" opacity=".45"/>
      <circle cx="60" cy="73" r="7" opacity=".28"/>
    </svg>`,
  headphones: `
    <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M24 66V55c0-20 16-36 36-36s36 16 36 36v11"/>
      <rect x="15" y="56" width="20" height="36" rx="9"/>
      <rect x="85" y="56" width="20" height="36" rx="9"/>
      <path d="M24 63c-4 6-4 23 0 29M96 63c4 6 4 23 0 29" opacity=".35"/>
    </svg>`,
  smartwatch: `
    <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="40" y="34" width="40" height="52" rx="12"/>
      <path d="M48 34V20h24v14M48 86v14h24V86"/>
      <path d="M60 52v11l7 5"/>
      <path d="M53 76h14" opacity=".45"/>
    </svg>`,
  tablet: `
    <svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
      <rect x="23" y="26" width="70" height="68" rx="11"/>
      <path d="M45 88h27" opacity=".45"/>
      <path d="M92 16l8 42" opacity=".42"/>
      <path d="M38 43h25M38 52h36" opacity=".3"/>
    </svg>`,
};

const state = {
  sessionId: makeId(),
  busy: false,
  view: 'chat',
  stageStates: {},
  currentResult: null,
  pendingMessage: null,
  healthTimer: null,
  traceCache: null,
  evalCache: null,
  insightsCache: null,
  insightsDays: 30,
  analytics: {
    visitorId: null,
    consent: null,
    region: null,
    regionLabel: null,
    options: null,
    self: null,
    busy: false,
  },
};

const els = {
  chatScroll: $('#chat-scroll'),
  hero: $('#hero'),
  messages: $('#messages'),
  composer: $('#composer'),
  input: $('#input'),
  sendBtn: $('#send-btn'),
  newChat: $('#new-chat'),
  healthPill: $('#health-pill'),
  healthText: $('#health-text'),
  inspectorEmpty: $('#inspector-empty'),
  inspectorBody: $('#inspector-body'),
  inspectorSummary: $('#inspector-summary'),
  stageList: $('#stage-list'),
  inspectorDetails: $('#inspector-details'),
  traceId: $('#trace-id'),
  rawToggle: $('#raw-toggle'),
  rawJson: $('#raw-json'),
  toast: $('#toast'),
  traceStats: $('#trace-stats'),
  traceList: $('#trace-list'),
  evalContent: $('#eval-content'),
  qwenDrawer: $('#qwen-drawer'),
  qwenToggle: $('#qwen-toggle'),
  qwenDrawerBody: $('#qwen-drawer-body'),
  qwenSub: $('#qwen-sub'),
  qwenOutputContent: $('#qwen-output-content'),
  consentBanner: $('#consent-banner'),
  privacyModal: $('#privacy-modal'),
  privacyBody: $('#privacy-body'),
  privacyClose: $('#privacy-close'),
  insightsContent: $('#insights-content'),
  insightsDays: $('#insights-days'),
};

/* ────────────────────────────── Small helpers ───────────────────────────── */

function makeId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `s-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char]);
}

function formatTWD(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `NT$${number.toLocaleString('zh-TW')}`;
}

function pct(value, digits = 0) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${(number * 100).toFixed(digits)}%`;
}

function formatMs(ms) {
  const number = Number(ms);
  if (!Number.isFinite(number) || number <= 0) return '—';
  if (number < 1000) return `${Math.round(number)} ms`;
  return `${(number / 1000).toFixed(1)} s`;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-TW', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function modeBadge(mode) {
  const meta = MODE_META[mode] || { label: mode || '未知', className: 'mode-badge--no_intent' };
  return `<span class="mode-badge ${meta.className}">${escapeHtml(meta.label)}</span>`;
}

function toast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3000);
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    els.chatScroll.scrollTo({ top: els.chatScroll.scrollHeight, behavior: 'smooth' });
  });
}

function autoGrow() {
  const input = els.input;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
}

/* ────────────────────────────── Health / views ──────────────────────────── */

async function loadHealth() {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    const health = await response.json();
    if (!response.ok || !health.ok) throw new Error(health.error || 'Ollama 無法連線');
    const missing = Object.entries(health.required || {})
      .filter(([, model]) => !model.ready)
      .map(([, model]) => model.name);
    if (missing.length === 0) {
      const chatLabel = health.required.chat.name === 'qwen3.5:9b-mlx' ? 'qwen3.5:9b (MLX)' : health.required.chat.name;
      setHealth('ok', `${health.required.decision.name} · ${chatLabel} 就緒`, `決策 ${health.required.decision.name} · 生成 ${health.required.chat.name} · 向量 ${health.required.embedding.name}`);
    } else if (health.required?.decision?.ready && health.required?.chat?.ready) {
      setHealth('warn', '向量檢索降級', `缺少模型：${missing.join('、')}；純關鍵詞仍可運作`);
    } else {
      setHealth('error', '模型尚未就緒', `缺少模型：${missing.join('、')}。請執行 ollama pull。`);
    }
  } catch (error) {
    setHealth('error', 'Ollama 未連線', error?.message || '請確認 Ollama 服務已啟動');
  }
}

function setHealth(kind, text, title) {
  els.healthPill.classList.remove('is-ok', 'is-warn', 'is-error');
  if (kind === 'ok') els.healthPill.classList.add('is-ok');
  if (kind === 'warn') els.healthPill.classList.add('is-warn');
  if (kind === 'error') els.healthPill.classList.add('is-error');
  els.healthText.textContent = text;
  els.healthPill.title = title || text;
}

function switchView(view) {
  state.view = view;
  $$('.nav-item').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.view === view);
  });
  $$('.view').forEach((section) => {
    const active = section.id === `view-${view}`;
    section.hidden = !active;
    section.classList.toggle('is-active', active);
  });
  if (view === 'traces') loadTraces();
  if (view === 'eval') loadEval();
  if (view === 'insights') loadInsights();
}

/* ────────────────────────────── Chat stream ─────────────────────────────── */

async function streamChat(message, onProgress) {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sessionId: state.sessionId }),
  });
  if (!response.ok || !response.body) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error || `伺服器回應 ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = null;
  let streamError = null;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n\n');
    buffer = chunks.pop() || '';
    for (const chunk of chunks) {
      let eventType = 'message';
      const dataLines = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      let data;
      try {
        data = JSON.parse(dataLines.join('\n'));
      } catch {
        continue;
      }
      if (eventType === 'progress') onProgress(data);
      else if (eventType === 'result') result = data;
      else if (eventType === 'error') streamError = new Error(data.error || '處理訊息時發生錯誤');
    }
  }
  if (streamError) throw streamError;
  if (!result) throw new Error('沒有收到完整的回覆，請再試一次。');
  return result;
}

function applyProgress(event) {
  if (!event?.stage || !state.stageStates[event.stage]) return;
  const current = state.stageStates[event.stage];
  if (['done', 'fallback', 'warning', 'skipped'].includes(event.status)) {
    current.status = event.status;
    if (event.summary) current.summary = event.summary;
    if (Number.isFinite(event.ms)) current.ms = event.ms;
  } else if (event.status === 'start' || event.status === 'progress') {
    current.status = event.status;
    if (event.summary) current.summary = event.summary;
  }
  if (state.pendingMessage) {
    const nextLabel = pendingLabel(event);
    if (nextLabel) state.pendingMessage.label.textContent = nextLabel;
  }
  renderStages(false);
}

function pendingLabel(event) {
  if (event.status === 'progress' && event.stage === 'rerank') {
    return `${event.summary || 'clef-flash 評分中'}…`;
  }
  if (event.stage === 'intent') return '正在判斷購物意圖…';
  if (event.stage === 'slots' || event.stage === 'classify') return '正在拆解需求與受控標籤…';
  if (event.stage === 'filter') return '正在用資料庫把關硬條件…';
  if (event.stage === 'retrieve') return '正在做關鍵詞與語意混合召回…';
  if (event.stage === 'rerank') return 'clef-flash 正在為候選商品評分…';
  if (event.stage === 'verify') return 'clef-flash 正在覆核硬約束…';
  if (event.stage === 'generate') return 'qwen3.5:9b 正在寫有依據的推薦…';
  if (event.stage === 'clarify') return '正在檢查是否需要追問…';
  return null;
}

function qwenStatus(label, tone = 'ok') {
  return `<span class="qwen-status ${tone === 'warn' ? 'qwen-status--warn' : tone === 'muted' ? 'qwen-status--muted' : ''}">${escapeHtml(label)}</span>`;
}

function prettyJsonText(raw) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function resetQwenDrawer() {
  els.qwenDrawer.dataset.open = 'false';
  els.qwenDrawerBody.hidden = true;
  els.qwenToggle.setAttribute('aria-expanded', 'false');
  els.qwenSub.textContent = '最新一回 · 預設收起';
  els.qwenOutputContent.innerHTML = '<p class="qwen-empty">送出需求後，這裡會顯示 Qwen 這一回的完整原始輸出。點箭嘴展開，預設收起。</p>';
}

function setQwenPending() {
  els.qwenSub.textContent = '等待這一回…';
  els.qwenOutputContent.innerHTML = '<p class="qwen-empty">Qwen 正在處理這個需求，完成後會顯示完整原始輸出。</p>';
}

function setQwenError(message) {
  els.qwenSub.textContent = '這一回沒有輸出';
  els.qwenOutputContent.innerHTML = `<p class="qwen-empty">這一回沒有取得 Qwen 輸出：${escapeHtml(message)}</p>`;
}

function renderQwenOutput(result) {
  const qwen = result.qwen || {};
  const extraction = qwen.extraction;
  const generation = qwen.generation;
  const sections = [];
  const summary = [];
  if (extraction?.raw) {
    sections.push(`
      <div class="qwen-section">
        <div class="qwen-section-title"><span>需求抽取 · ${escapeHtml(extraction.model || 'qwen3.5:9b')}</span>${extraction.usedFallback ? qwenStatus('降級', 'warn') : qwenStatus('完整 JSON')}</div>
        <pre class="qwen-pre">${escapeHtml(prettyJsonText(extraction.raw))}</pre>
      </div>`);
    summary.push('需求抽取');
  } else if (extraction?.error) {
    sections.push(`
      <div class="qwen-section">
        <div class="qwen-section-title"><span>需求抽取</span>${qwenStatus('無輸出', 'warn')}</div>
        <p class="qwen-note">${escapeHtml(extraction.error)}</p>
      </div>`);
  }
  if (generation?.called) {
    const rejected = generation.guard && generation.guard.ok === false;
    const status = rejected
      ? qwenStatus('guard 退回，模板接手', 'warn')
      : generation.usedFallback ? qwenStatus('降級', 'warn') : qwenStatus('已通過 guard');
    let body = '';
    if (generation.usedFallback) {
      body += `<p class="qwen-note">Qwen 這回的原始輸出${rejected ? '未通過證據檢查，' : '不可用，'}最終回覆改用證據化模板。</p>`;
    }
    if (generation.answer) {
      body += `<p class="qwen-note">生成內容</p><pre class="qwen-pre" style="margin-bottom:8px">${escapeHtml(generation.answer)}</pre>`;
    }
    if (generation.raw) {
      body += `<p class="qwen-note">原始輸出</p><pre class="qwen-pre">${escapeHtml(generation.raw)}</pre>`;
    } else if (generation.error) {
      body += `<p class="qwen-note">${escapeHtml(generation.error)}</p>`;
    }
    sections.push(`
      <div class="qwen-section">
        <div class="qwen-section-title"><span>推薦生成 · ${escapeHtml(generation.model || 'qwen3.5:9b')}</span>${status}</div>
        ${body}
      </div>`);
    summary.push('推薦生成');
  } else if (generation && generation.called === false) {
    sections.push(`
      <div class="qwen-section">
        <div class="qwen-section-title"><span>推薦生成</span>${qwenStatus('未呼叫', 'muted')}</div>
        <p class="qwen-note">這一回沒有呼叫 Qwen 生成推薦。</p>
      </div>`);
  } else if (extraction?.raw) {
    sections.push(`
      <div class="qwen-section">
        <div class="qwen-section-title"><span>推薦生成</span>${qwenStatus('未呼叫', 'muted')}</div>
        <p class="qwen-note">這一回先追問或還沒有可推薦的候選，因此沒有呼叫 Qwen 生成推薦。</p>
      </div>`);
    summary.push('未生成');
  }
  if (!sections.length) {
    sections.push('<p class="qwen-empty">這一回沒有呼叫 Qwen。</p>');
  }
  els.qwenOutputContent.innerHTML = sections.join('');
  els.qwenSub.textContent = summary.length ? `最新一回 · ${summary.join('＋')} · 完整原始輸出` : '最新一回 · 沒有 Qwen 輸出';
}

async function sendMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || state.busy) return;
  state.busy = true;
  els.sendBtn.disabled = true;
  els.input.value = '';
  autoGrow();
  els.hero.hidden = true;
  appendUserMessage(text);
  appendPendingMessage();
  setQwenPending();
  startInspector();
  scrollToBottom();
  try {
    const result = await streamChat(text, applyProgress);
    state.pendingMessage?.element.remove();
    state.pendingMessage = null;
    appendAssistantMessage(result);
    renderInspectorFinal(result);
    renderQwenOutput(result);
    scrollToBottom();
  } catch (error) {
    state.pendingMessage?.element.remove();
    state.pendingMessage = null;
    appendErrorMessage(error?.message || '處理訊息時發生錯誤');
    renderInspectorError(error?.message || '處理訊息時發生錯誤');
    setQwenError(error?.message || '處理訊息時發生錯誤');
    toast(error?.message || '處理訊息時發生錯誤');
    scrollToBottom();
  } finally {
    state.busy = false;
    els.sendBtn.disabled = false;
    els.input.focus();
  }
}

function appendUserMessage(text) {
  const element = document.createElement('div');
  element.className = 'message user';
  element.innerHTML = `<div class="user-bubble">${escapeHtml(text)}</div>`;
  els.messages.append(element);
}

function appendPendingMessage() {
  const element = document.createElement('div');
  element.className = 'message assistant is-pending';
  element.innerHTML = `
    <div class="assistant-avatar">S</div>
    <div class="assistant-main">
      <div class="assistant-bubble">
        <span class="assistant-name">Shopping MVP</span>
        <div class="thinking-line">
          <span class="thinking-dots"><span></span><span></span><span></span></span>
          <span class="pending-label">正在判斷購物意圖…</span>
        </div>
      </div>
    </div>`;
  els.messages.append(element);
  state.pendingMessage = { element, label: $('.pending-label', element) };
}

function appendErrorMessage(message) {
  const element = document.createElement('div');
  element.className = 'message assistant';
  element.innerHTML = `
    <div class="assistant-avatar">S</div>
    <div class="assistant-main">
      <div class="assistant-bubble">
        <span class="assistant-name">Shopping MVP</span>
        <p>${escapeHtml(message)}</p>
      </div>
      <div class="no-match-note"><span class="note-icon">!</span><span>這次沒有完成處理。請確認 Ollama 與模型狀態後再試一次。</span></div>
    </div>`;
  els.messages.append(element);
}

function appendAssistantMessage(result) {
  const element = document.createElement('div');
  element.className = 'message assistant';
  const quickReplies = (result.quickReplies || []).map((reply) => (
    `<button class="quick-reply" type="button" data-reply="${escapeHtml(reply)}">${escapeHtml(reply)}</button>`
  )).join('');
  const products = result.products || [];
  let productsHtml = '';
  if (products.length) {
    const isNear = result.mode === 'no_match';
    productsHtml = `
      <div class="result-toolbar">
        <span><strong>${products.length} 個${isNear ? '近似' : ''}選項</strong>${isNear ? ' · 尚未完全符合條件' : ' · 全部通過硬條件過濾'}</span>
        <span>評分 = 55% 軟偏好 · 25% 混合召回 · 20% 品質</span>
      </div>
      ${isNear ? '<div class="no-match-note"><span class="note-icon">!</span><span>目前沒有完全符合所有條件的商品。以下是雷達範圍內最接近的選項，卡片上標示了尚未符合的條件。</span></div>' : ''}
      <div class="product-grid product-grid--${Math.min(products.length, 3)}">${products.map(productCard).join('')}</div>`;
  }
  element.innerHTML = `
    <div class="assistant-avatar">S</div>
    <div class="assistant-main">
      <div class="assistant-bubble">
        <span class="assistant-name">Shopping MVP</span>
        <p>${escapeHtml(result.message || '')}</p>
      </div>
      ${quickReplies ? `<div class="quick-replies">${quickReplies}</div>` : ''}
      ${productsHtml}
    </div>`;
  els.messages.append(element);
  trackProductImpressions(products);
  refreshPurchaseButtons();
}

/* ────────────────────────────── Product cards ───────────────────────────── */

function productCard(product) {
  const category = CATEGORY_META[product.category] || { label: product.categoryLabel || '商品', tone: '#e7e0d2', accent: '#4e4d45' };
  const evidence = (product.evidence || [])
    .filter((item) => item.score5 !== null && item.score5 !== undefined)
    .sort((a, b) => b.normalized - a.normalized || b.weight - a.weight);
  const topEvidence = evidence.slice(0, 2);
  const tags = uniqueValues([
    ...(product.featureLabels || []),
    ...(product.materialLabels || []).slice(0, 1),
    ...(product.useCaseLabels || []).slice(0, 1),
  ]).slice(0, 3);
  const exact = product.exact !== false;
  const stockLow = Number(product.stock) <= 6;
  const verify = product.verification;
  let verifyHtml = '';
  if (verify && verify.probability !== null && verify.probability !== undefined) {
    const warn = verify.probability < 0.5;
    verifyHtml = `<div class="verify-line ${warn ? 'is-warn' : ''}">${warn ? 'clef 覆核偏低' : 'clef-flash 硬約束覆核'} ${pct(verify.probability)}</div>`;
  } else if (!exact) {
    verifyHtml = '<div class="verify-line is-warn">未通過全部硬約束 · 列為近似選項</div>';
  }

  return `
    <article class="product-card ${product.rank === 1 && exact ? 'is-top' : ''}" data-exact="${exact}" data-product-id="${escapeHtml(product.id)}">
      <div class="product-art" style="--tone:${category.tone};--accent:${category.accent}">
        <span class="art-rank">${exact ? 'TOP' : 'NEAR'} ${String(product.rank).padStart(2, '0')}</span>
        <span class="art-cat">${escapeHtml(category.label)}</span>
        ${ICONS[product.category] || ICONS.laptop}
        <span class="art-brand">${escapeHtml(product.brand)}</span>
      </div>
      <div class="product-body">
        <div class="product-topline">
          <span class="brand-label">${escapeHtml(product.brand)}</span>
          <span class="rating"><span class="star">★</span>${escapeHtml(Number(product.rating).toFixed(1))}</span>
        </div>
        <h3 class="product-name">${escapeHtml(product.name)}</h3>
        <div class="price-row">
          <span class="price">${formatTWD(product.price)}</span>
          ${product.originalPrice && product.originalPrice > product.price ? `<span class="price-original">${formatTWD(product.originalPrice)}</span>` : ''}
          ${product.promo ? `<span class="promo-tag">${escapeHtml(product.promo)}</span>` : ''}
        </div>
        <div class="stock-line ${stockLow ? 'is-low' : ''}">${stockLow ? '僅剩' : '現貨'} ${escapeHtml(product.stock)} 件${product.exact ? ' · 可立即確認' : ''}</div>
        <div class="tag-row">${tags.map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div>
        ${topEvidence.length ? `
          <div class="evidence-strip">
            ${topEvidence.map((item) => `
              <div class="evidence-row">
                <span class="evidence-label">${escapeHtml(item.label)}</span>
                <span class="evidence-track"><i style="width:${Math.max(4, Math.round(item.normalized * 100))}%"></i></span>
                <span class="evidence-score">${Number(item.score5).toFixed(1)}</span>
              </div>`).join('')}
          </div>` : ''}
        ${verifyHtml}
        ${product.unmet?.length ? `
          <div class="unmet-box">
            <strong>尚未符合</strong>
            <ul>${product.unmet.map((item) => `<li>${escapeHtml(item.detail || item.label)}</li>`).join('')}</ul>
          </div>` : ''}
        <div class="card-action-row">
          <button class="card-detail-toggle" type="button" aria-expanded="false">查看完整證據</button>
          <button class="record-purchase-btn" type="button" data-purchase-id="${escapeHtml(product.id)}" hidden>記錄購買（Demo）</button>
        </div>
        <div class="card-detail" hidden>
          <p>${escapeHtml(product.description || '')}</p>
          ${specGrid(product.specs)}
          <span class="detail-label">商品事實</span>
          <p class="detail-meta">
            材質：${escapeHtml((product.materialLabels || []).join('、') || '—')} ·
            產地：${escapeHtml(product.origin || '—')} ·
            重量：${escapeHtml(product.weight_g)} g ·
            顏色：${escapeHtml((product.colorLabels || []).join('、') || '—')}<br>
            適用：${escapeHtml((product.useCaseLabels || []).join('、') || '—')} ·
            對象：${escapeHtml((product.targetUserLabels || []).join('、') || '—')} ·
            保固：${escapeHtml(product.warrantyMonths || '—')} 個月
          </p>
          ${evidence.length ? `
            <span class="detail-label">clef-flash 軟偏好評分（滿分 5）</span>
            <div class="detail-scores">
              ${evidence.map((item) => `
                <div class="detail-score">
                  <span class="evidence-label">${escapeHtml(item.label)}</span>
                  <span class="evidence-track"><i style="width:${Math.max(4, Math.round(item.normalized * 100))}%"></i></span>
                  <span class="evidence-score">${Number(item.score5).toFixed(1)}</span>
                </div>`).join('')}
            </div>` : ''}
          ${verify ? `<span class="detail-label">硬約束覆核</span><p class="detail-meta">clef-flash noul 判定候選商品滿足所有硬條件的機率：${verify.probability !== null ? pct(verify.probability) : '未取得'}${verify.passed === false ? '（偏低）' : ''}。</p>` : ''}
        </div>
      </div>
    </article>`;
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function specGrid(specs) {
  const entries = Object.entries(specs || {});
  if (!entries.length) return '';
  return `<dl class="spec-grid">${entries.map(([key, value]) => (
    `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(value)}</dd>`
  )).join('')}</dl>`;
}

function handleMessagesClick(event) {
  const quick = event.target.closest('.quick-reply');
  if (quick) {
    sendMessage(quick.dataset.reply || quick.textContent);
    return;
  }
  const purchase = event.target.closest('.record-purchase-btn');
  if (purchase) {
    void recordDemoPurchase(purchase);
    return;
  }
  const toggle = event.target.closest('.card-detail-toggle');
  if (toggle) {
    const card = toggle.closest('.product-card');
    const detail = $('.card-detail', card);
    const willOpen = detail.hidden;
    detail.hidden = !willOpen;
    card.classList.toggle('is-open', willOpen);
    toggle.setAttribute('aria-expanded', String(willOpen));
    toggle.textContent = willOpen ? '收起完整證據' : '查看完整證據';
    if (willOpen && state.analytics.consent === true && !card.dataset.viewTracked) {
      card.dataset.viewTracked = '1';
      trackProductEvent('product_view', card.dataset.productId);
    }
  }
}

/* ────────────────────────────── Inspector ───────────────────────────────── */

function blankStageStates() {
  return Object.fromEntries(STAGES.map((stage) => [stage.key, { status: 'pending' }]));
}

function startInspector() {
  state.stageStates = blankStageStates();
  state.currentResult = null;
  els.inspectorEmpty.hidden = true;
  els.inspectorBody.hidden = false;
  els.rawJson.hidden = true;
  els.rawJson.textContent = '';
  els.rawToggle.setAttribute('aria-expanded', 'false');
  els.traceId.textContent = '…';
  els.traceId.title = '等待決策完成';
  els.inspectorSummary.innerHTML = `
    <div class="mode-line">
      <span class="mode-badge mode-badge--clarify">分析中</span>
      <span class="trace-total">正在等待結果</span>
    </div>
    <div class="intent-box">
      <div class="intent-top">
        <span class="intent-label">購物意圖機率</span>
        <span class="intent-value">—</span>
      </div>
      <div class="meter"><i style="width:0%"></i></div>
      <p class="intent-sub">clef-flash noul · 依照對話判斷是否具有購物意圖</p>
    </div>`;
  els.inspectorDetails.innerHTML = '';
  renderStages(false);
}

function renderStages(finalized) {
  const stages = STAGES.map((stage) => {
    const current = state.stageStates[stage.key] || { status: 'pending' };
    let status = current.status;
    if (finalized && ['pending', 'start', 'progress'].includes(status)) status = 'skipped';
    let icon = '·';
    if (status === 'done') icon = '✓';
    else if (status === 'fallback' || status === 'warning') icon = '!';
    else if (status === 'skipped') icon = '–';
    else if (status === 'start' || status === 'progress') icon = '';
    return `
      <li class="stage-item" data-status="${status}">
        <span class="stage-icon" aria-hidden="true">${icon}</span>
        <span class="stage-copy">
          <span class="stage-title">${escapeHtml(stage.label)}</span>
          <span class="stage-summary">${escapeHtml(current.summary || stage.hint)}</span>
        </span>
        <span class="stage-ms">${formatMs(current.ms)}</span>
      </li>`;
  }).join('');
  els.stageList.innerHTML = stages;
}

function chip(label, value, kind) {
  const prefix = kind === 'exclude' ? '排除 ' : '';
  return `<span class="chip chip--${kind}">${escapeHtml(prefix + label)}：${escapeHtml(value)}</span>`;
}

function renderInspectorFinal(result) {
  const decision = result.decision || {};
  const intent = decision.intent || {};
  const needs = decision.needs;
  const hard = decision.hardConstraints || [];
  const soft = decision.softPreferences || [];
  const counts = decision.counts || {};
  const products = result.products || [];
  const mode = MODE_META[result.mode] || MODE_META.no_intent;
  state.currentResult = result;
  els.traceId.textContent = result.traceId ? result.traceId.slice(0, 8) : '—';
  els.traceId.title = result.traceId || '';
  els.rawJson.textContent = JSON.stringify(decision, null, 2);
  const modesWithoutNeeds = ['no_intent', 'clarify_intent', 'feedback'];
  const showIntent = intent && Number.isFinite(Number(intent.probability));
  const intentThreshold = Number(intent?.threshold) || 0.55;
  const feedbackOverride = Boolean(intent?.feedbackOverride);
  const effectiveShopping = intent?.effective === undefined
    ? Boolean(intent && Number(intent.probability) >= intentThreshold)
    : intent.effective === true;
  const intentMeterClass = feedbackOverride ? 'meter--muted' : effectiveShopping ? 'meter--green' : '';
  let intentNote = `clef-flash noul · 門檻 ${pct(intentThreshold)}`;
  if (feedbackOverride) {
    intentNote = `clef-flash noul ${pct(intent.probability)} · 偵測到回饋／情緒訊息，規則覆寫為不進入購物流程`;
  } else if (intent?.reason === 'uncertain' || result.mode === 'clarify_intent') {
    intentNote += ' · 介於門檻之間，先確認';
  } else if (effectiveShopping) {
    intentNote += ' · 已達門檻，進入購物流程';
  } else {
    intentNote += ' · 低於門檻，不進入購物流程';
  }
  if (intent?.usedFallback) intentNote += ' · 已使用關鍵詞備援';
  const hardChips = hard.map((item) => chip(item.label, item.value, item.kind === 'exclude' ? 'exclude' : 'hard')).join('');
  const softChips = soft.map((item) => {
    const kind = item.kind === 'soft' ? 'soft' : 'soft';
    return `<span class="chip chip--${kind}">${escapeHtml(item.label)}</span>`;
  }).join('');
  const nearCount = counts.nearMisses ? ` · 近似 ${counts.nearMisses}` : '';
  let summary = `
    <div class="mode-line">
      ${modeBadge(result.mode)}
      <span class="trace-total">${formatMs(decision.timings?.totalMs)}</span>
    </div>
    ${showIntent ? `
      <div class="intent-box">
        <div class="intent-top">
          <span class="intent-label">購物意圖機率${intent.usedFallback ? '（降級判定）' : ''}</span>
          <span class="intent-value">${pct(intent.probability)}</span>
        </div>
        <div class="meter ${intentMeterClass}"><i style="width:${Math.max(2, Math.round(intent.probability * 100))}%"></i></div>
        <p class="intent-sub">${escapeHtml(intentNote)}</p>
      </div>` : ''}`;
  if (needs && !modesWithoutNeeds.includes(result.mode)) {
    summary += `
      <div class="section-label"><span>理解的硬約束</span><span>${hard.length} 項</span></div>
      <div class="chip-row">${hardChips || '<span class="soft-muted">目前沒有硬約束</span>'}</div>
      <div class="section-label"><span>軟偏好</span><span>${soft.length} 項</span></div>
      <div class="chip-row">${softChips || '<span class="soft-muted">尚未提供軟偏好；將以混合召回與商品評分排序</span>'}</div>`;
  }
  if (counts && counts.catalog) {
    summary += `
      <div class="section-label"><span>檢索漏斗</span><span>${escapeHtml(decision.query ? truncate(decision.query, 34) : '')}</span></div>
      <div class="funnel">
        <div class="funnel-item"><b>${escapeHtml(counts.catalog)}</b><span>目錄商品</span></div>
        <div class="funnel-item"><b>${counts.afterHardFilter === null || counts.afterHardFilter === undefined ? '—' : escapeHtml(counts.afterHardFilter)}</b><span>完全符合${counts.afterHardFilter === 0 ? nearCount : ''}</span></div>
        <div class="funnel-item"><b>${counts.fused === undefined || counts.fused === null ? '—' : escapeHtml(counts.fused)}</b><span>融合召回</span></div>
        <div class="funnel-item"><b>${escapeHtml(counts.finalists ?? products.length)}</b><span>最終選項</span></div>
      </div>`;
  }
  if (products.length) {
    summary += `
      <div class="section-label"><span>最終候選</span><span>${result.mode === 'no_match' ? '近似' : '已排序'}</span></div>
      <div class="shortlist">
        ${products.map((product) => {
          const verification = product.verification;
          return `
            <div class="shortlist-item">
              <span class="shortlist-rank">${product.rank}</span>
              <span class="shortlist-name">${escapeHtml(product.name)}<small>${escapeHtml(product.brand)} · ${formatTWD(product.price)}</small></span>
              <span class="shortlist-score ${verification && verification.probability !== null && verification.probability < 0.5 ? 'is-warn' : ''}">${Number(product.finalScore).toFixed(1)}${verification && verification.probability !== null ? ` · ✓${Math.round(verification.probability * 100)}` : ''}</span>
            </div>`;
        }).join('')}
      </div>`;
  }
  els.inspectorSummary.innerHTML = summary;
  const stageStatesForRender = { ...state.stageStates };
  state.stageStates = stageStatesForRender;
  renderStages(true);
  const timingRows = [
    ['意圖判定', decision.timings?.intentMs],
    ['槽位抽取', decision.timings?.extractionMs],
    ['受控分類', decision.timings?.classifierMs],
    ['重排', decision.timings?.rerankMs],
    ['硬約束覆核', decision.timings?.verificationMs],
    ['生成', decision.timings?.generationMs],
  ].filter(([, value]) => Number.isFinite(value));
  let details = '';
  if (timingRows.length) {
    details += `
      <div class="section-label"><span>階段耗時</span><span>本地模型</span></div>
      <div class="timing-list">
        ${timingRows.map(([label, value]) => `<span>${escapeHtml(label)}</span><b>${escapeHtml(formatMs(value))}</b>`).join('')}
      </div>`;
  }
  if ((decision.errors || []).length) {
    details += `
      <div class="error-note">
        <strong>降級紀錄</strong>
        <ul>${decision.errors.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
      </div>`;
  }
  els.inspectorDetails.innerHTML = details;
}

function truncate(value, length) {
  const text = String(value || '');
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

function renderInspectorError(message) {
  state.stageStates = state.stageStates || blankStageStates();
  els.traceId.textContent = 'ERR';
  els.inspectorSummary.innerHTML = `
    <div class="mode-line">${modeBadge('no_intent')}<span class="trace-total">未完成</span></div>
    <div class="error-note">
      <strong>請求失敗</strong>
      ${escapeHtml(message)}
    </div>`;
  renderStages(true);
  els.inspectorDetails.innerHTML = '';
}

function resetInspector() {
  state.stageStates = {};
  state.currentResult = null;
  els.inspectorBody.hidden = true;
  els.inspectorEmpty.hidden = false;
  els.traceId.textContent = '—';
  els.traceId.title = '';
  els.rawJson.hidden = true;
  els.rawJson.textContent = '';
  els.rawToggle.setAttribute('aria-expanded', 'false');
  els.inspectorSummary.innerHTML = '';
  els.stageList.innerHTML = '';
  els.inspectorDetails.innerHTML = '';
}

function resetChat() {
  if (state.busy) {
    toast('請等目前這次回覆完成，再開始新對話。');
    return;
  }
  state.sessionId = makeId();
  els.messages.innerHTML = '';
  els.hero.hidden = false;
  els.input.value = '';
  autoGrow();
  resetInspector();
  resetQwenDrawer();
  switchView('chat');
  els.chatScroll.scrollTo({ top: 0, behavior: 'smooth' });
  els.input.focus();
}

/* ────────────────────── Privacy consent & visitor analytics ─────────────── */

const VISITOR_STORAGE_KEY = 'shoppingMvpVisitorId';
const CONSENT_STORAGE_KEY = 'shoppingMvpAnalyticsConsent';

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage disabled: analytics consent simply cannot persist.
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function getOrCreateVisitorId() {
  let visitorId = storageGet(VISITOR_STORAGE_KEY);
  if (!visitorId || !/^[a-zA-Z0-9_-]{8,80}$/.test(visitorId)) {
    visitorId = makeId();
    storageSet(VISITOR_STORAGE_KEY, visitorId);
  }
  return visitorId;
}

function showConsentBanner() {
  if (els.consentBanner) els.consentBanner.hidden = false;
}

function hideConsentBanner() {
  if (els.consentBanner) els.consentBanner.hidden = true;
}

function isPrivacyOpen() {
  return Boolean(els.privacyModal && !els.privacyModal.hidden);
}

async function loadPrivacyOptions() {
  if (state.analytics.options) return state.analytics.options;
  try {
    const response = await fetch('/api/privacy/options', { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '隱私選項載入失敗');
    state.analytics.options = payload;
    return payload;
  } catch {
    return null;
  }
}

async function initAnalytics() {
  state.analytics.visitorId = getOrCreateVisitorId();
  const stored = storageGet(CONSENT_STORAGE_KEY);
  state.analytics.consent = stored === 'granted' ? true : stored === 'denied' ? false : null;
  void loadPrivacyOptions();
  if (state.analytics.consent === null) {
    showConsentBanner();
    return;
  }
  hideConsentBanner();
  refreshPurchaseButtons();
  if (state.analytics.consent !== true) return;
  try {
    const response = await fetch(`/api/privacy/me?visitorId=${encodeURIComponent(state.analytics.visitorId)}`, { cache: 'no-store' });
    if (!response.ok) return;
    const self = await response.json();
    if (!self.analyticsConsent) {
      // Server has no active consent for this browser id (for example, data was cleared).
      state.analytics.consent = null;
      storageRemove(CONSENT_STORAGE_KEY);
      refreshPurchaseButtons();
      showConsentBanner();
      return;
    }
    state.analytics.self = self;
    state.analytics.region = self.ipRegion || null;
    state.analytics.regionLabel = self.ipRegionLabel || null;
  } catch {
    // Keep local state; tracking requests will simply fail silently while offline.
  }
}

function refreshPurchaseButtons() {
  const granted = state.analytics.consent === true;
  $$('.record-purchase-btn').forEach((button) => {
    button.hidden = !granted;
  });
}

async function setAnalyticsConsent(granted) {
  if (state.analytics.busy) return;
  if (!granted && state.analytics.consent !== true) {
    // First-time refusal: no analytics record is sent to the server at all.
    state.analytics.consent = false;
    storageSet(CONSENT_STORAGE_KEY, 'denied');
    hideConsentBanner();
    refreshPurchaseButtons();
    toast('已選擇只保留必要功能，不會記錄分析事件。');
    if (isPrivacyOpen()) await refreshPrivacyData();
    return;
  }
  state.analytics.busy = true;
  try {
    const response = await fetch('/api/analytics/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: state.analytics.visitorId, analytics: granted }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || '無法更新同意狀態');
    state.analytics.consent = granted;
    storageSet(CONSENT_STORAGE_KEY, granted ? 'granted' : 'denied');
    state.analytics.region = granted ? payload.ipRegion : null;
    state.analytics.regionLabel = granted ? payload.ipRegionLabel : null;
    hideConsentBanner();
    refreshPurchaseButtons();
    toast(granted
      ? '已允許分析資料；你可以隨時在「隱私」撤回。'
      : '已撤回分析同意，未來不會再記錄新的分析事件。');
    if (isPrivacyOpen()) await refreshPrivacyData();
  } catch (error) {
    toast(error?.message || '無法更新同意狀態，請稍後再試。');
  } finally {
    state.analytics.busy = false;
  }
}

function trackProductEvent(type, productId) {
  if (state.analytics.consent !== true || !productId) return;
  fetch('/api/analytics/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      visitorId: state.analytics.visitorId,
      events: [{ type, productId }],
    }),
  }).catch(() => {});
}

function trackProductImpressions(products) {
  if (state.analytics.consent !== true) return;
  const events = (products || [])
    .filter((product) => product && product.id)
    .map((product) => ({ type: 'product_impression', productId: product.id }));
  if (!events.length) return;
  fetch('/api/analytics/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ visitorId: state.analytics.visitorId, events }),
  }).catch(() => {});
}

async function recordDemoPurchase(button) {
  if (state.analytics.consent !== true) {
    toast('請先在「隱私」允許分析資料，才能記錄 Demo 購買。');
    return;
  }
  if (button.disabled) return;
  const productId = button.dataset.purchaseId;
  const productName = button.closest('.product-card')?.querySelector('.product-name')?.textContent || productId;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = '記錄中…';
  try {
    const response = await fetch('/api/analytics/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: state.analytics.visitorId, productId, quantity: 1 }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || payload.error || '無法記錄購買');
    button.textContent = '已記錄購買 ✓';
    button.classList.add('is-recorded');
    toast(`已記錄 Demo 購買：${productName}`);
    if (isPrivacyOpen()) await refreshPrivacyData();
  } catch (error) {
    button.disabled = false;
    button.textContent = originalText;
    toast(error?.message || '無法記錄購買，請稍後再試。');
  }
}

function profileSelect(id, options, current, disabled) {
  const choices = [{ value: '', label: '不透露' }, ...(options || [])]
    .map((option) => `<option value="${escapeHtml(option.value)}" ${String(current || '') === String(option.value) ? 'selected' : ''}>${escapeHtml(option.label)}</option>`)
    .join('');
  return `<select id="${id}" ${disabled ? 'disabled' : ''}>${choices}</select>`;
}

function privacyHistoryList(items, kind) {
  if (!items || !items.length) return '<p class="privacy-muted">尚無紀錄。</p>';
  const rows = items.slice(0, 6).map((item) => {
    const name = item.name || item.productId || '商品';
    const when = formatDate(kind === 'view' ? item.viewedAt : item.purchasedAt);
    const extra = kind === 'purchase'
      ? `${formatTWD(item.unitPrice)} × ${escapeHtml(item.quantity)}`
      : [item.brand, item.category ? (CATEGORY_META[item.category]?.label || item.category) : ''].filter(Boolean).join(' · ');
    return `<li class="privacy-history-row"><span class="privacy-history-name">${escapeHtml(name)}</span><span class="privacy-history-meta">${escapeHtml(extra)} · ${escapeHtml(when)}</span></li>`;
  }).join('');
  const more = items.length > 6 ? `<p class="privacy-muted">共 ${items.length} 筆，僅顯示最近 6 筆；完整資料可下載匯出檔。</p>` : '';
  return `<ul class="privacy-history">${rows}</ul>${more}`;
}

function renderPrivacyModal() {
  if (!els.privacyBody) return;
  const options = state.analytics.options;
  const self = state.analytics.self;
  if (!options) {
    els.privacyBody.innerHTML = '<div class="empty-state">目前無法讀取隱私選項，請稍後再試。</div>';
    return;
  }
  if (!self && state.analytics.loadError) {
    els.privacyBody.innerHTML = `<div class="empty-state">無法讀取你的資料：${escapeHtml(state.analytics.loadError)}</div>`;
    return;
  }
  const granted = state.analytics.consent === true;
  const decided = state.analytics.consent !== null;
  const statusLabel = !decided ? '尚未選擇' : granted ? '分析已開啟' : '只保留必要功能';
  const statusTone = granted ? 'is-on' : decided ? 'is-off' : 'is-undecided';
  const profile = self?.profile || { gender: null, ageGroup: null, country: null };
  const counts = self?.counts || { impressions: 0, views: 0, purchases: 0, units: 0, revenue: 0 };
  const profileOptions = options.profileOptions || {};
  const disabled = granted ? '' : 'disabled';
  const actionButtons = granted
    ? '<button type="button" class="privacy-action-btn privacy-action-btn--secondary" data-privacy-action="withdraw">撤回分析同意</button>'
    : `<button type="button" class="privacy-action-btn privacy-action-btn--primary" data-privacy-action="allow">允許分析</button>${!decided ? '<button type="button" class="privacy-action-btn privacy-action-btn--secondary" data-privacy-action="decline">只保留必要功能</button>' : ''}`;
  els.privacyBody.innerHTML = `
    <div class="privacy-status ${statusTone}">
      <div>
        <span class="privacy-state-pill">${statusLabel}</span>
        <p>${granted ? '你已明確同意收集第一方商品互動與 Demo 購買紀錄，用於商家聚合洞察。' : '目前只使用購物對話需要的功能；不會寫入分析事件。'}</p>
      </div>
      <div class="privacy-actions">${actionButtons}</div>
    </div>

    <div class="privacy-notice">
      <strong>我們刻意不收集什麼</strong>
      <p>不會儲存原始 IP，也不會用 IP 推斷國籍。IP 只在同意時用來推估粗略網路地區（例如國家代碼或「本機／未知」）。性別、年齡層與國家／地區只由你自願自填，所有欄位都可以不透露；我們也不會用瀏覽行為推測這些資料。</p>
    </div>

    <section class="privacy-section">
      <h3>可選的自填資料</h3>
      <p class="privacy-muted">只有在你允許分析時才能儲存。這些資料會用於商家的人口統計，低於 ${options.minCohort} 人的分組不會顯示。</p>
      <div class="privacy-form">
        <label>性別${profileSelect('privacy-gender', profileOptions.gender, profile.gender, !granted)}</label>
        <label>年齡層${profileSelect('privacy-age', profileOptions.ageGroup, profile.ageGroup, !granted)}</label>
        <label>國家／地區${profileSelect('privacy-country', profileOptions.country, profile.country, !granted)}</label>
      </div>
      <div class="privacy-form-actions">
        <button type="button" class="privacy-action-btn privacy-action-btn--primary" data-privacy-action="save-profile" ${disabled}>儲存自填資料</button>
        <span class="privacy-muted">IP 推測地區：${escapeHtml(self?.ipRegionLabel || '未推測')} <em>（僅粗略地區，不是國籍）</em></span>
      </div>
    </section>

    <section class="privacy-section">
      <h3>你的分析資料</h3>
      <div class="privacy-counts">
        <div><b>${counts.impressions}</b><span>商品曝光</span></div>
        <div><b>${counts.views}</b><span>商品查看</span></div>
        <div><b>${counts.purchases}</b><span>Demo 購買</span></div>
        <div><b>${formatTWD(counts.revenue)}</b><span>累計金額</span></div>
      </div>
      <div class="privacy-history-columns">
        <div>
          <h4>觀看紀錄</h4>
          ${privacyHistoryList(self?.recentViews || [], 'view')}
        </div>
        <div>
          <h4>購買紀錄（Demo）</h4>
          ${privacyHistoryList(self?.purchases || [], 'purchase')}
        </div>
      </div>
    </section>

    <section class="privacy-section">
      <h3>你的資料權利</h3>
      <p class="privacy-muted">你可以下載自己的分析資料，或要求刪除。刪除會移除：商品曝光／查看、Demo 購買、自填資料、IP 推測地區與同意紀錄。此操作只針對分析資料，不會刪除本機的對話內容與模型決策日誌。</p>
      <div class="privacy-rights-actions">
        <button type="button" class="privacy-action-btn privacy-action-btn--secondary" data-privacy-action="export">下載我的分析資料</button>
        <button type="button" class="privacy-action-btn privacy-action-btn--danger" data-privacy-action="delete">刪除我的分析資料</button>
      </div>
      <p class="privacy-footnote">事件與 Demo 購買紀錄會在 ${escapeHtml(options.retentionDays)} 天後清除。同意政策版本：${escapeHtml(options.policyVersion)}。商家洞察只顯示聚合資料，不提供個人明細或原始 IP。</p>
    </section>`;
}

async function refreshPrivacyData() {
  state.analytics.loadError = null;
  try {
    const response = await fetch(`/api/privacy/me?visitorId=${encodeURIComponent(state.analytics.visitorId)}`, { cache: 'no-store' });
    const self = await response.json();
    if (!response.ok) throw new Error(self.message || self.error || '讀取失敗');
    state.analytics.self = self;
    // Keep the browser consent flag in sync with the server authoritatively when a record exists.
    if (self.known && Boolean(self.analyticsConsent) !== (state.analytics.consent === true)) {
      state.analytics.consent = Boolean(self.analyticsConsent);
      storageSet(CONSENT_STORAGE_KEY, state.analytics.consent ? 'granted' : 'denied');
      refreshPurchaseButtons();
    }
    if (self.ipRegion) state.analytics.region = self.ipRegion;
    state.analytics.regionLabel = self.ipRegionLabel || null;
  } catch (error) {
    state.analytics.loadError = error?.message || '讀取失敗';
  }
  if (isPrivacyOpen()) renderPrivacyModal();
}

async function openPrivacyModal() {
  if (!els.privacyModal) return;
  state.analytics.self = state.analytics.self || null;
  els.privacyModal.hidden = false;
  els.privacyBody.innerHTML = '<div class="empty-state">正在讀取你的資料…</div>';
  const panel = els.privacyModal.querySelector('.modal-panel');
  panel?.focus();
  await loadPrivacyOptions();
  await refreshPrivacyData();
}

function closePrivacyModal() {
  if (!els.privacyModal) return;
  els.privacyModal.hidden = true;
  $('#privacy-open')?.focus();
}

async function savePrivacyProfile() {
  if (state.analytics.consent !== true) {
    toast('請先允許分析，再儲存自填資料。');
    return;
  }
  try {
    const response = await fetch('/api/privacy/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        visitorId: state.analytics.visitorId,
        gender: $('#privacy-gender')?.value || '',
        ageGroup: $('#privacy-age')?.value || '',
        country: $('#privacy-country')?.value || '',
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || payload.error || '儲存失敗');
    toast('已儲存自填資料。');
    await refreshPrivacyData();
  } catch (error) {
    toast(error?.message || '無法儲存自填資料。');
  }
}

async function exportPrivacyData() {
  try {
    const response = await fetch(`/api/privacy/export?visitorId=${encodeURIComponent(state.analytics.visitorId)}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('無法匯出資料');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'shopping-mvp-analytics-export.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    toast('已下載你的分析資料匯出檔。');
  } catch (error) {
    toast(error?.message || '無法匯出資料。');
  }
}

async function deletePrivacyData() {
  if (!window.confirm('確定要刪除所有分析資料嗎？這會移除商品曝光／查看、Demo 購買、自填資料、IP 推測地區與同意紀錄，且無法復原。')) return;
  try {
    const response = await fetch(`/api/privacy/me?visitorId=${encodeURIComponent(state.analytics.visitorId)}`, { method: 'DELETE' });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || '刪除失敗');
    state.analytics.self = null;
    state.analytics.consent = false;
    state.analytics.region = null;
    state.analytics.regionLabel = null;
    storageSet(CONSENT_STORAGE_KEY, 'denied');
    hideConsentBanner();
    refreshPurchaseButtons();
    closePrivacyModal();
    toast('已刪除分析資料。');
  } catch (error) {
    toast(error?.message || '無法刪除資料。');
  }
}

async function handlePrivacyAction(event) {
  const button = event.target.closest('[data-privacy-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.privacyAction;
  if (action === 'allow') await setAnalyticsConsent(true);
  else if (action === 'withdraw' || action === 'decline') await setAnalyticsConsent(false);
  else if (action === 'save-profile') await savePrivacyProfile();
  else if (action === 'export') await exportPrivacyData();
  else if (action === 'delete') await deletePrivacyData();
}

/* ──────────────────────── Merchant insights view ─────────────────────────── */

function insightBars(dist, emptyText) {
  const buckets = dist?.buckets || [];
  if (!buckets.length) {
    const suppressed = dist?.suppressedBuckets ? `（已隱藏 ${dist.suppressedBuckets} 個小樣本分組）` : '';
    return `<p class="insight-empty">${escapeHtml(emptyText || `未達 ${dist?.minCohort || state.analytics.options?.minCohort || 5} 人門檻或尚無資料`)}${escapeHtml(suppressed)}</p>`;
  }
  const max = Math.max(...buckets.map((bucket) => Number(bucket.count) || 0), 1);
  return `<div class="insight-bars">${buckets.map((bucket) => `
    <div class="insight-bar-row">
      <span class="insight-bar-label">${escapeHtml(bucket.label || bucket.value)}</span>
      <span class="insight-bar-track"><i style="width:${Math.max(4, Math.round((Number(bucket.count) / max) * 100))}%"></i></span>
      <span class="insight-bar-count">${Number(bucket.count).toLocaleString('zh-TW')}</span>
    </div>`).join('')}</div>`;
}

function renderInsights(data) {
  if (!els.insightsContent) return;
  const totals = data.totals || {};
  const k = data.minCohort || state.analytics.options?.minCohort || 5;
  const topProducts = data.topProducts || [];
  const categories = data.categories || [];
  const productRows = topProducts.map((product, index) => `
    <tr>
      <td>${index + 1}. ${escapeHtml(product.name)}<small>${escapeHtml(product.brand)} · ${escapeHtml(CATEGORY_META[product.category]?.label || product.category)}</small></td>
      <td>${Number(product.impressions || 0).toLocaleString('zh-TW')}</td>
      <td>${Number(product.views || 0).toLocaleString('zh-TW')}</td>
      <td>${Number(product.orders || 0).toLocaleString('zh-TW')}</td>
      <td>${formatTWD(product.revenue || 0)}</td>
    </tr>`).join('');
  const categoryHtml = categories.length
    ? insightBars({ buckets: categories.map((category) => ({
        label: CATEGORY_META[category.category]?.label || category.category,
        count: category.views,
      })), minCohort: 0 })
    : '<p class="insight-empty">尚無品類互動資料。</p>';
  const statItems = [
    ['活躍訪客', Number(totals.activeVisitors || 0).toLocaleString('zh-TW'), `近 ${data.periodDays} 天有互動`],
    ['同意訪客', Number(totals.consentedVisitors || 0).toLocaleString('zh-TW'), '目前同意分析'],
    ['商品曝光', Number(totals.impressions || 0).toLocaleString('zh-TW'), '推薦卡片出現次數'],
    ['商品查看', Number(totals.views || 0).toLocaleString('zh-TW'), '展開完整證據次數'],
    ['Demo 購買', Number(totals.orders || 0).toLocaleString('zh-TW'), `共 ${Number(totals.units || 0).toLocaleString('zh-TW')} 件`],
    ['營收', formatTWD(totals.revenue || 0), '以標價計算的 Demo 金額'],
    ['查看 → 購買', pct(Number(totals.purchaseRate) || 0), `曝光 → 查看 ${pct(Number(totals.viewRate) || 0)}`],
  ];
  const empty = !Number(totals.activeVisitors) && !topProducts.length;
  els.insightsContent.innerHTML = `
    <div class="stat-grid">${statItems.map(([label, value, sub]) => `
      <div class="stat-card insight-stat">
        <span class="stat-label">${escapeHtml(label)}</span>
        <span class="stat-value">${escapeHtml(value)}</span>
        <span class="stat-sub">${escapeHtml(sub)}</span>
      </div>`).join('')}</div>
    ${empty ? '<div class="empty-state insight-empty-state"><strong>還沒有可顯示的資料</strong>開啟分析同意並與商品卡片互動後，這裡會出現聚合洞察。不同意分析的使用者仍可正常使用購物對話。</div>' : ''}
    <div class="eval-panel insight-note">
      <p><strong>隱私優先的聚合規則：</strong>只納入目前仍同意分析的訪客；撤回同意者不再計入。自填人口統計與 IP 粗略地區的每個分組至少需要 ${escapeHtml(k)} 位訪客才會顯示，低於門檻的分組會被隱藏。沒有個人明細、沒有原始 IP、沒有原始對話文字。</p>
    </div>
    <div class="insight-columns">
      <section class="eval-panel">
        <h2>熱門商品</h2>
        ${productRows ? `<div class="insight-table-wrap"><table class="eval-table insight-table">
          <thead><tr><th>商品</th><th>曝光</th><th>查看</th><th>購買</th><th>營收</th></tr></thead>
          <tbody>${productRows}</tbody>
        </table></div>` : '<p class="insight-empty">尚無商品互動紀錄。</p>'}
      </section>
      <section class="eval-panel">
        <h2>品類表現</h2>
        <p class="insight-panel-sub">依商品查看次數排序</p>
        ${categoryHtml}
      </section>
    </div>
    <section class="eval-panel">
      <h2>自填人口統計</h2>
      <p class="insight-panel-sub">以下只使用使用者自願填寫的資料，不會由 IP 或瀏覽紀錄推論。低於 ${escapeHtml(k)} 人的分組不顯示。</p>
      <div class="demographics-grid">
        <div><h3>性別</h3>${insightBars(data.demographics?.gender, '尚無足夠的自填性別資料')}</div>
        <div><h3>年齡層</h3>${insightBars(data.demographics?.ageGroup, '尚無足夠的自填年齡層資料')}</div>
        <div><h3>國家／地區</h3>${insightBars(data.demographics?.country, '尚無足夠的自填國家／地區資料')}</div>
      </div>
    </section>
    <section class="eval-panel">
      <h2>IP 粗略地區 <span class="insight-tag">不是國籍</span></h2>
      <p class="insight-panel-sub">${escapeHtml(data.ipRegions?.note || 'IP 僅用於推估粗略網路地區，不能推斷國籍；不儲存原始 IP。')}</p>
      ${insightBars(data.ipRegions, '尚無足夠的 IP 粗略地區資料')}
    </section>
    <p class="eval-footnote">只顯示聚合資料，沒有訪客清單或個別行為。更新時間：${escapeHtml(formatDate(data.generatedAt))}。IP 推測地區可能不準確，不能當成國籍、族裔或語言判定。</p>`;
}

async function loadInsights() {
  if (!els.insightsContent) return;
  const days = Number(els.insightsDays?.value || state.insightsDays || 30);
  state.insightsDays = days;
  els.insightsContent.innerHTML = '<div class="empty-state">正在整理聚合資料…</div>';
  try {
    const response = await fetch(`/api/insights?days=${days}`, { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || payload.error || '讀取失敗');
    state.insightsCache = payload;
    renderInsights(payload);
  } catch (error) {
    els.insightsContent.innerHTML = `<div class="empty-state">目前無法讀取商家洞察：${escapeHtml(error?.message || '讀取失敗')}</div>`;
  }
}

/* ────────────────────────────── Traces view ─────────────────────────────── */

async function loadTraces() {
  els.traceList.innerHTML = '<div class="empty-state">正在讀取本機決策日誌…</div>';
  try {
    const response = await fetch('/api/traces?limit=30', { cache: 'no-store' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '讀取失敗');
    state.traceCache = payload;
    renderTraceStats(payload.stats || {});
    renderTraces(payload.traces || []);
  } catch (error) {
    els.traceStats.innerHTML = '';
    els.traceList.innerHTML = `<div class="empty-state"><strong>讀不到紀錄</strong>${escapeHtml(error?.message || '請稍後再試')}</div>`;
  }
}

function renderTraceStats(stats) {
  const recommended = (stats.modes?.recommend || 0) + (stats.modes?.no_match || 0);
  els.traceStats.innerHTML = `
    <div class="stat-card"><span class="stat-label">Conversations</span><span class="stat-value">${escapeHtml(stats.total ?? 0)}</span><span class="stat-sub">已寫入的本機決策</span></div>
    <div class="stat-card"><span class="stat-label">Avg. latency</span><span class="stat-value">${escapeHtml(formatMs(stats.avgMs))}</span><span class="stat-sub">端到端平均延遲</span></div>
    <div class="stat-card"><span class="stat-label">P95 latency</span><span class="stat-value">${escapeHtml(formatMs(stats.p95Ms))}</span><span class="stat-sub">端到端 P95</span></div>
    <div class="stat-card"><span class="stat-label">Grounded outcomes</span><span class="stat-value">${escapeHtml(recommended)}</span><span class="stat-sub">推薦 + 近似選項</span></div>
    <div class="stat-card"><span class="stat-label">Fallback / warnings</span><span class="stat-value">${escapeHtml(stats.warnings ?? 0)}</span><span class="stat-sub">${escapeHtml(stats.fallbackGenerations ?? 0)} 次生成降級</span></div>`;
}

function renderTraces(traces) {
  if (!traces.length) {
    els.traceList.innerHTML = `
      <div class="empty-state">
        <strong>還沒有決策紀錄</strong>
        回到「選物對話」送出第一個需求，這裡就會出現意圖、候選、分數與延遲。<br>
        <button class="ghost-btn" type="button" data-go-chat style="margin-top:14px">前往對話 →</button>
      </div>`;
    const button = $('[data-go-chat]', els.traceList);
    button?.addEventListener('click', () => switchView('chat'));
    return;
  }
  els.traceList.innerHTML = traces.map((trace) => {
    const decision = trace.decision || {};
    const products = trace.products || [];
    const tags = [];
    if (trace.quickReplies?.length) tags.push(`追問選項 ${trace.quickReplies.length}`);
    if (decision.counts?.catalog) tags.push(`目錄 ${decision.counts.catalog} → 符合 ${decision.counts.afterHardFilter ?? '—'} → 重排 ${decision.counts.reranked ?? '—'}`);
    if (decision.needs?.category && decision.needs.category !== 'unknown') tags.push(`品類 ${CATEGORY_META[decision.needs.category]?.label || decision.needs.category}`);
    if (trace.answer) tags.push('已生成回覆');
    return `
      <article class="trace-card">
        <div class="trace-card-head">
          <div>
            <p class="trace-query">${escapeHtml(trace.message)}</p>
            <p class="trace-reply">${escapeHtml(trace.answer)}</p>
          </div>
          <div class="trace-side">
            ${modeBadge(trace.mode)}
            <div>${escapeHtml(formatDate(trace.timestamp))}</div>
            <div>${escapeHtml(formatMs(decision.timings?.totalMs))}</div>
          </div>
        </div>
        ${products.length ? `<div class="trace-tags">${products.map((product) => `<span class="trace-tag">#${product.rank} ${escapeHtml(product.brand)} ${escapeHtml(product.name)} · ${formatTWD(product.price)}${product.verification?.probability != null ? ` · ✓${Math.round(product.verification.probability * 100)}%` : ''}</span>`).join('')}</div>` : ''}
        ${tags.length ? `<div class="trace-tags">${tags.map((tag) => `<span class="trace-tag">${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
        <details>
          <summary>查看決策 JSON</summary>
          <pre class="trace-json">${escapeHtml(JSON.stringify(decision, null, 2))}</pre>
        </details>
      </article>`;
  }).join('');
}

/* ────────────────────────────── Evaluation view ─────────────────────────── */

async function loadEval() {
  els.evalContent.innerHTML = '<div class="empty-state">正在讀取評估報告…</div>';
  try {
    const response = await fetch('/api/eval', { cache: 'no-store' });
    const report = await response.json();
    if (!response.ok) throw new Error(report.error || '讀取失敗');
    state.evalCache = report;
    renderEval(report);
  } catch (error) {
    els.evalContent.innerHTML = `<div class="empty-state"><strong>讀不到評估報告</strong>${escapeHtml(error?.message || '請稍後再試')}</div>`;
  }
}

function renderEval(report) {
  if (!report || report.available === false) {
    els.evalContent.innerHTML = `
      <div class="empty-state">
        <strong>尚未產生評估報告</strong>
        執行 <code>node scripts/evaluate.mjs --limit 16 --stratified</code> 後重新整理，就能看到實際量測的離線指標。
      </div>`;
    return;
  }
  const metrics = report.metrics || {};
  const meta = report.meta || {};
  const categoryRows = Object.entries(report.byCategory || {});
  const stat = (label, value, sub) => `
    <div class="stat-card">
      <span class="stat-label">${escapeHtml(label)}</span>
      <span class="stat-value">${escapeHtml(value)}</span>
      <span class="stat-sub">${escapeHtml(sub)}</span>
    </div>`;
  const tiles = [
    stat('Intent accuracy', pct(metrics.intentAccuracy), '購物 / 非購物意圖'),
    stat('Slot F1', pct(metrics.slotF1), '核心槽位微平均'),
    stat('Mode accuracy', pct(metrics.modeAccuracy), '推薦 / 追問 / 無匹配 / 非購物'),
    stat('Recall@3', pct(metrics.recallAt3), '可推薦案例的合格商品覆蓋'),
    stat('Top-1 hit', pct(metrics.top1HitRate), '第 1 名落在合格集合'),
    stat('Hard satisfaction', pct(metrics.hardSatisfactionRate), '回傳商品滿足標註硬約束'),
    stat('Avg. latency', formatMs(metrics.avgLatencyMs), `${report.sampleSize} 筆樣本 · 不生成文案`),
  ].join('');
  const extra = metrics.ndcgAt3 !== undefined
    ? stat('NDCG@3', metrics.ndcgAt3.toFixed(3), '二元相關性 · 折算排序品質')
    : '';
  els.evalContent.innerHTML = `
    <div class="eval-grid">${tiles}${extra}</div>
    <div class="eval-panel">
      <h2>這次量測了什麼</h2>
      <p>
        資料集共 <strong>${escapeHtml(report.datasetSize ?? '—')}</strong> 筆標註案例，本次抽樣 <strong>${escapeHtml(report.sampleSize ?? '—')}</strong> 筆（${escapeHtml(meta.sampling || '分層抽樣')}），
        使用 <code>${escapeHtml(meta.chatModel || 'qwen3.5:9b')}</code> 抽取槽位、<code>${escapeHtml(meta.decisionModel || 'clef-flash')}</code> 做意圖與重排；
        為縮短離線執行時間，評估模式不生成推薦文案（<code>generateAnswer=false</code>），並在 ${escapeHtml(formatDate(report.generatedAt))} 完成。
      </p>
      <div class="eval-note" style="margin-top:13px">
        <div>
          <h3>怎麼看這些數字</h3>
          <p>Slot F1 是核心槽位（品類、預算、產地、排除條件、必要條件、軟偏好、場景、對象、顏色）的微平均；Recall@3 / Top-1 以標註槽位在目錄中實際可完全符合的商品集合為正解；無匹配案例則檢查系統是否正確回報無完全匹配。</p>
        </div>
        <div>
          <h3>不要過度解讀</h3>
          <p>評估集是合成的標註案例，不是線上點擊資料；抽取與排序指標會受模型版本、Ollama 版本與機器效能影響。這個頁面顯示的是最後一次執行的離線結果，完整定義見 README。</p>
        </div>
      </div>
    </div>
    ${categoryRows.length ? `
      <div class="eval-panel">
        <h2>分類別表現</h2>
        <table class="eval-table">
          <thead><tr><th>Category</th><th>Samples</th><th>Intent</th><th>Slot F1</th><th>Recall@3</th><th>Avg</th></tr></thead>
          <tbody>
            ${categoryRows.map(([category, row]) => {
              const nonShopping = category === 'non_shopping';
              return `
              <tr>
                <td>${escapeHtml(CATEGORY_META[category]?.label || category)}</td>
                <td>${escapeHtml(row.count ?? '—')}</td>
                <td>${pct(row.intentAccuracy)}</td>
                <td>${nonShopping ? '—' : pct(row.slotF1)}</td>
                <td>${nonShopping ? '—' : pct(row.recallAt3)}</td>
                <td>${escapeHtml(formatMs(row.avgLatencyMs))}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>` : ''}
    <p class="eval-footnote">
      重跑方式：<code>node scripts/evaluate.mjs --limit 16 --stratified</code>。完整重跑：<code>node scripts/evaluate.mjs</code>（會使用全部案例，耗時較長）。
      資料集重建：<code>node scripts/build-eval.mjs</code>。
    </p>`;
}

/* ────────────────────────────── Event wiring ────────────────────────────── */

function wireEvents() {
  $$('.nav-item').forEach((button) => {
    button.addEventListener('click', () => switchView(button.dataset.view));
  });
  $$('[data-view-link]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      switchView('chat');
    });
  });
  $('#prompt-grid').addEventListener('click', (event) => {
    const card = event.target.closest('[data-prompt]');
    if (card) sendMessage(card.dataset.prompt);
  });
  els.composer.addEventListener('submit', (event) => {
    event.preventDefault();
    sendMessage(els.input.value);
  });
  els.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      sendMessage(els.input.value);
    }
  });
  els.input.addEventListener('input', autoGrow);
  els.newChat.addEventListener('click', resetChat);
  els.messages.addEventListener('click', handleMessagesClick);
  els.qwenToggle.addEventListener('click', () => {
    const willOpen = els.qwenDrawerBody.hidden;
    els.qwenDrawerBody.hidden = !willOpen;
    els.qwenDrawer.dataset.open = String(willOpen);
    els.qwenToggle.setAttribute('aria-expanded', String(willOpen));
  });
  els.rawToggle.addEventListener('click', () => {
    const willOpen = els.rawJson.hidden;
    els.rawJson.hidden = !willOpen;
    els.rawToggle.setAttribute('aria-expanded', String(willOpen));
    els.rawJson.scrollTop = 0;
  });
  $('#refresh-traces').addEventListener('click', loadTraces);
  $('#refresh-eval').addEventListener('click', loadEval);
  $('#refresh-insights')?.addEventListener('click', loadInsights);
  els.insightsDays?.addEventListener('change', loadInsights);
  $('#privacy-open')?.addEventListener('click', () => { void openPrivacyModal(); });
  $('#consent-learn')?.addEventListener('click', () => { void openPrivacyModal(); });
  $('#consent-allow')?.addEventListener('click', () => { void setAnalyticsConsent(true); });
  $('#consent-essential')?.addEventListener('click', () => { void setAnalyticsConsent(false); });
  els.privacyClose?.addEventListener('click', closePrivacyModal);
  if (els.privacyModal) {
    els.privacyModal.addEventListener('click', (event) => {
      if (event.target === els.privacyModal) {
        closePrivacyModal();
        return;
      }
      void handlePrivacyAction(event);
    });
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isPrivacyOpen()) closePrivacyModal();
  });
}

function init() {
  wireEvents();
  autoGrow();
  resetInspector();
  resetQwenDrawer();
  void initAnalytics();
  loadHealth();
  clearInterval(state.healthTimer);
  state.healthTimer = setInterval(loadHealth, 30000);
  els.input.focus();
}

init();
