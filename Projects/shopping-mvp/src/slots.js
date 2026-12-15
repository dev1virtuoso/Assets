import { config } from './config.js';
import { systemOne, chatJson } from './ollama.js';
import {
  BRANDS,
  CATEGORIES,
  COLORS,
  COLOR_IDS,
  HARD_FEATURES,
  MATERIALS,
  ORIGINS,
  SOFT_PREFERENCES,
  STYLES,
  TARGET_USERS,
  USE_CASES,
} from './vocab.js';

const CATEGORY_KEYS = Object.keys(CATEGORIES);
const ORIGIN_LABELS = Object.values(ORIGINS);
const TARGET_KEYS = Object.keys(TARGET_USERS);
const MATERIAL_KEYS = Object.keys(MATERIALS);
const COLOR_KEYS = COLOR_IDS;

export const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    category: { type: 'string', enum: [...CATEGORY_KEYS, 'unknown', 'other'] },
    budget_max: { type: ['number', 'null'] },
    budget_min: { type: ['number', 'null'] },
    quantity: { type: 'integer', minimum: 1, maximum: 99 },
    origin: { type: 'string', enum: [...ORIGIN_LABELS, 'unknown'] },
    target_users: { type: 'array', items: { type: 'string', enum: TARGET_KEYS } },
    must_have: { type: 'array', items: { type: 'string', enum: Object.keys(HARD_FEATURES) } },
    soft_preferences: { type: 'array', items: { type: 'string', enum: Object.keys(SOFT_PREFERENCES) } },
    use_cases: { type: 'array', items: { type: 'string', enum: Object.keys(USE_CASES) } },
    styles: { type: 'array', items: { type: 'string', enum: Object.keys(STYLES) } },
    colors: { type: 'array', items: { type: 'string', enum: COLOR_KEYS } },
    not_material: { type: 'array', items: { type: 'string', enum: MATERIAL_KEYS } },
    not_origin: { type: 'array', items: { type: 'string', enum: ORIGIN_LABELS } },
    not_brand: { type: 'array', items: { type: 'string' } },
    not_color: { type: 'array', items: { type: 'string', enum: COLOR_KEYS } },
    semantic_query: { type: 'string' },
  },
  required: [
    'category', 'budget_max', 'budget_min', 'quantity', 'origin', 'target_users',
    'must_have', 'soft_preferences', 'use_cases', 'styles', 'colors', 'not_material',
    'not_origin', 'not_brand', 'not_color', 'semantic_query',
  ],
};

export function emptyNeeds() {
  return {
    category: 'unknown',
    budgetMax: null,
    budgetMin: null,
    quantity: 1,
    origin: null,
    targetUsers: [],
    mustHave: [],
    softPreferences: [],
    useCases: [],
    styles: [],
    colors: [],
    notMaterials: [],
    notOrigins: [],
    notBrands: [],
    notColors: [],
    semanticQuery: '',
  };
}

function unique(values) {
  return [...new Set(values)];
}

function normalizeStrings(value) {
  return unique((Array.isArray(value) ? value : []).map((item) => String(item || '').trim()).filter(Boolean));
}

function filterEnum(value, allowed) {
  return normalizeStrings(value).filter((item) => allowed.includes(item));
}

export function normalizeNeeds(raw) {
  const needs = emptyNeeds();
  if (!raw || typeof raw !== 'object') return needs;
  const category = String(raw.category || 'unknown');
  needs.category = CATEGORY_KEYS.includes(category) || category === 'other' ? category : 'unknown';
  const budgetMax = Number(raw.budget_max);
  const budgetMin = Number(raw.budget_min);
  needs.budgetMax = Number.isFinite(budgetMax) && budgetMax > 0 && budgetMax <= 100_000_000 ? Math.round(budgetMax) : null;
  needs.budgetMin = Number.isFinite(budgetMin) && budgetMin > 0 && budgetMin <= 100_000_000 ? Math.round(budgetMin) : null;
  if (needs.budgetMin !== null && needs.budgetMax !== null && needs.budgetMin > needs.budgetMax) {
    [needs.budgetMin, needs.budgetMax] = [needs.budgetMax, needs.budgetMin];
  }
  const quantity = Number(raw.quantity);
  needs.quantity = Number.isFinite(quantity) ? Math.min(99, Math.max(1, Math.round(quantity))) : 1;
  needs.origin = ORIGIN_LABELS.includes(raw.origin) ? raw.origin : null;
  needs.targetUsers = filterEnum(raw.target_users, TARGET_KEYS);
  needs.mustHave = filterEnum(raw.must_have, Object.keys(HARD_FEATURES));
  needs.softPreferences = filterEnum(raw.soft_preferences, Object.keys(SOFT_PREFERENCES));
  needs.useCases = filterEnum(raw.use_cases, Object.keys(USE_CASES));
  needs.styles = filterEnum(raw.styles, Object.keys(STYLES));
  needs.colors = filterEnum(raw.colors, COLOR_KEYS);
  needs.notMaterials = filterEnum(raw.not_material, MATERIAL_KEYS);
  needs.notOrigins = unique(normalizeStrings(raw.not_origin).filter((item) => ORIGIN_LABELS.includes(item)));
  needs.notBrands = normalizeStrings(raw.not_brand).map((brand) => brand.toLowerCase()).slice(0, 12);
  needs.notColors = filterEnum(raw.not_color, COLOR_KEYS);
  needs.semanticQuery = String(raw.semantic_query || '').trim().slice(0, 160);
  return needs;
}

export function describeNeedsForPrompt(needs) {
  if (!needs) return '（無）';
  return JSON.stringify(
    {
      category: needs.category,
      budget_max: needs.budgetMax,
      budget_min: needs.budgetMin,
      quantity: needs.quantity,
      origin: needs.origin || 'unknown',
      target_users: needs.targetUsers,
      must_have: needs.mustHave,
      soft_preferences: needs.softPreferences,
      use_cases: needs.useCases,
      styles: needs.styles,
      colors: needs.colors,
      not_material: needs.notMaterials,
      not_origin: needs.notOrigins,
      not_brand: needs.notBrands,
      not_color: needs.notColors,
      semantic_query: needs.semanticQuery,
    },
    null,
    0,
  );
}

const EXTRACTION_SYSTEM_PROMPT = `你是 Shopping MVP 的購物需求抽取器，只輸出符合 schema 的 JSON，所有值使用枚舉 id，不要解釋。
合併「目前已知需求」與新訊息；若使用者更換品類、調整預算、放寬或取消條件，移除舊值，輸出完整需求。
- category：laptop 筆電/筆記型電腦/電腦、smartphone 手機/智慧型手機、headphones 耳機/耳罩/真無線、smartwatch 智慧手錶/運動錶、tablet 平板/平板電腦；未提 unknown；清單外 other。
- budget_max / budget_min：TWD 整數，元以內→上限、至少→下限；未提 null。quantity 未提 1。
- origin：「日本製」→日本；「不要中國製」→not_origin ["中國"]；未要求 unknown。排除材質放 not_material，排除品牌放 not_brand（小寫），排除顏色放 not_color。
- 必要功能才放 must_have：waterproof 防水/IP68/IP67、noise_cancelling 降噪、quick_charge 快充、stylus 觸控筆/S Pen、cellular 5G/LTE/行動網路、discrete_gpu 獨立顯卡/RTX、touchscreen 觸控螢幕。
- 偏好放 soft_preferences：lightweight 輕便/輕薄、performance 效能、battery 續航、display 螢幕素質、camera 相機/拍照、value 性價比、business 商務、durable 耐用、style 外觀、quiet 安靜、comfortable 舒適、large_storage 大容量、gift 送禮。
- use_cases：work 工作辦公、study 學習、gaming 遊戲、creative 創作剪輯、travel 旅行、commute 通勤、calls 會議通話、fitness 運動健身、home 居家娛樂、outdoor 戶外、photography 攝影拍照。styles、target_users 只填明確提到的；「商務筆電」不是商務人士。colors 是想買的顏色。
- semantic_query：15–30 字正向摘要，不含「不要」。
不確定就 null、[] 或 unknown，不要自行添加條件。`;

function buildTranscript(history, currentMessage) {
  const lines = [];
  for (const message of (history || []).slice(-8)) {
    const role = message.role === 'assistant' ? '助理' : message.role === 'user' ? '使用者' : '系統';
    const text = String(message.content || '').replace(/\s+/g, ' ').slice(0, 500);
    if (text) lines.push(`${role}：${text}`);
  }
  lines.push(`使用者：${currentMessage}`);
  return lines.join('\n');
}

export function buildClefQuestions() {
  const categoryCriteria = {};
  const categoryDescriptions = {
    laptop: 'The user is looking for a laptop or notebook computer.',
    smartphone: 'The user is looking for a smartphone or mobile phone.',
    headphones: 'The user is looking for headphones, earbuds or a headset.',
    smartwatch: 'The user is looking for a smartwatch or fitness watch.',
    tablet: 'The user is looking for a tablet computer.',
    other: 'The user explicitly wants a product category that is not one of the five listed categories.',
    unknown: 'The conversation does not state or clearly imply any product category.',
  };
  for (const key of [...CATEGORY_KEYS, 'other', 'unknown']) {
    categoryCriteria[key] = categoryDescriptions[key];
  }
  const originCriteria = { unknown: 'No country of origin is requested or excluded by the user.' };
  for (const [key, label] of Object.entries(ORIGINS)) {
    originCriteria[key] = `The user explicitly requires the product to be made in ${label} (${label}).`;
  }
  const targetCriteria = { unknown: 'No target user group or demographic is stated.' };
  for (const [key, item] of Object.entries(TARGET_USERS)) {
    targetCriteria[key] = `The user explicitly mentions the target user group: ${item.label}.`;
  }
  const useCaseCriteria = { unknown: 'No usage scenario is stated.' };
  for (const [key, item] of Object.entries(USE_CASES)) {
    useCaseCriteria[key] = `The main scenario is: ${item.label}.`;
  }
  return {
    category: {
      type: 'choice',
      instructions: 'Which product category is the user shopping for? Answer unknown when no category is stated; answer other only for a category outside the list.',
      criteria: categoryCriteria,
    },
    origin: {
      type: 'choice',
      instructions: 'Does the user explicitly require a specific country of origin? Answer unknown if no country requirement is stated.',
      criteria: originCriteria,
    },
    target_user: {
      type: 'choice',
      instructions: 'Which target user group does the user explicitly mention or clearly imply as the intended user of the product? Answer unknown if none.',
      criteria: targetCriteria,
    },
    use_case: {
      type: 'choice',
      instructions: 'What is the main usage scenario mentioned for the product? Answer unknown if no scenario is mentioned.',
      criteria: useCaseCriteria,
    },
  };
}

function bestChoice(answer) {
  if (!answer || !answer.choice) return null;
  const choice = String(answer.choice);
  const probability = Number(answer.probabilities?.[choice] ?? answer.confidence ?? 0);
  return { choice, probability, confidence: Number(answer.confidence ?? 0), probabilities: answer.probabilities || {} };
}

function normalizeClassifier(rawAnswers) {
  const result = {};
  for (const [key, answer] of Object.entries(rawAnswers || {})) {
    result[key] = bestChoice(answer);
  }
  return result;
}

const TARGET_MENTION_RE = /(學生|上班族|商務人士|創作者|設計師|遊戲玩家|電競玩家|玩家|運動愛好者|運動員|跑者|旅行者|旅客|兒童|小孩|小朋友|孩子|長者|長輩|老人|銀髮族)/;
const USE_CASE_TEXT_RE = {
  work: /(工作|辦公|辦公室|上班(?!族)|文書|生產力)/,
  study: /(學習|上課|上學|學校|大學)/,
  gaming: /(遊戲(?!玩家)|電競(?!玩家)|打 game|gaming)/i,
  creative: /(創作(?!者)|剪輯|剪片|設計|繪圖|修圖|影音|音樂製作)/,
  travel: /(旅行(?!者)|旅遊|出國|飛機|搭機|出差|商旅|度假|渡假)/,
  commute: /(通勤|上下班)/,
  calls: /(會議|通話|視訊|線上會議|meeting)/i,
  fitness: /(運動(?!愛好者|員)|健身|跑步|慢跑|三鐵|訓練)/,
  home: /(居家|追劇|家庭|娛樂|看電影|串流)/,
  outdoor: /(戶外|登山|爬山|露營|健行|越野)/,
  photography: /(攝影|拍照|拍片|錄影|vlog)/i,
};
const SOFT_TEXT_RE = {
  lightweight: /(輕便|輕薄|輕量|輕盈|不重|很輕|好攜帶|方便攜帶)/,
  performance: /(效能|性能|運算|不卡|順暢|電競級)/,
  battery: /(續航|電池大|電池持久|電力持久)/,
  display: /(螢幕素質|螢幕好|螢幕漂亮|螢幕大|高刷|高更新率|oled|120hz|144hz|165hz|2k|3k|4k)/i,
  camera: /((?:相機|拍照).{0,4}(?:好|強|厲害|漂亮)|相機規格|拍照效果)/,
  business: /(商務(?!人士)|正式|專業)/,
  value: /(性價比|cp值|cp 值|划算|便宜|超值|預算有限)/i,
  style: /(好看|外型|外觀|設計感|漂亮|有質感)/,
  durable: /(耐用|耐操|堅固|防摔)/,
  comfortable: /(舒適|舒服|好戴|不壓耳)/,
  large_storage: /(大容量|容量大|儲存空間大|儲存大)/,
  quiet: /(安靜|靜音|無風扇|低噪音)/,
  gift: /(送禮|禮物|送人)/,
};
const HARD_FEATURE_TEXT_RE = {
  waterproof: /(防水|防塵|抗水|ip68|ip67|ip54|ipx4|5atm)/i,
  noise_cancelling: /(降噪|主動降噪|抗噪|anc)/i,
  quick_charge: /(快充|快速充電)/,
  stylus: /(觸控筆|手寫筆|apple pencil|s pen|spen)/i,
  cellular: /(5g|lte|行動網路|行動網絡|esim|蜂巢網路)/i,
  discrete_gpu: /(獨立顯卡|獨顯|rtx|geforce)/i,
  touchscreen: /(觸控螢幕|觸控面板|觸控顯示|可觸控|觸控筆電)/,
};
const STYLE_TEXT_RE = {
  business: /(商務(?!人士)|正式)/,
  minimalist: /(簡約|極簡)/,
  sporty: /(運動風|機能風)/,
  casual: /(休閒)/,
  outdoor: /(戶外|登山)/,
  tech: /(科技|科技感|極客)/,
  vintage: /(復古)/,
  cute: /(可愛|療癒)/,
};

/**
 * Fuse the free-text extractor with clef's controlled choices. clef is the
 * authority for category; qwen keeps ownership of budgets, exclusions and free
 * slots. A clef origin can fill an empty qwen origin only at high confidence.
 */
export function reconcile(baseNeeds, classifier, message = '') {
  const needs = { ...baseNeeds };
  const category = classifier.category;
  if (category) {
    const accepted = category.probability >= config.thresholds.choiceAccept;
    if (accepted) {
      if (category.choice === 'other') needs.category = 'other';
      else if (CATEGORY_KEYS.includes(category.choice)) needs.category = category.choice;
    }
  }
  const origin = classifier.origin;
  if (!needs.origin && origin && origin.choice !== 'unknown' && ORIGINS[origin.choice] && origin.probability >= config.thresholds.originChoiceAccept) {
    needs.origin = ORIGINS[origin.choice];
  }
  const target = classifier.target_user;
  const explicitTarget = TARGET_MENTION_RE.test(message);
  if (target && target.choice !== 'unknown' && TARGET_KEYS.includes(target.choice) && target.probability >= 0.6 && explicitTarget) {
    const existing = new Set(needs.targetUsers);
    existing.add(target.choice);
    needs.targetUsers = [...existing];
  }
  const useCase = classifier.use_case;
  if (useCase && useCase.choice !== 'unknown' && USE_CASES[useCase.choice] && useCase.probability >= 0.55) {
    if (!needs.useCases.includes(useCase.choice)) needs.useCases.push(useCase.choice);
  }
  return needs;
}

/* -------------------------------------------------------------------------- */
/* Deterministic fallback parser                                              */
/* -------------------------------------------------------------------------- */

const NEGATION_PREFIX = /(?:不要|不想要|不需要|不考慮|別|不想|不能是|不可以是|避免|排除|拒收|非|無|沒有|don't want|do not want|no)\s*$/i;
const NEGATION_SUFFIX = /^\s*(?:不要|不行|不考慮|不可以|out|排除)/;

function isNegated(text, term) {
  let index = text.indexOf(term);
  while (index !== -1) {
    const prefix = text.slice(Math.max(0, index - 10), index);
    const suffix = text.slice(index + term.length, index + term.length + 8);
    if (!NEGATION_PREFIX.test(prefix) && !NEGATION_SUFFIX.test(suffix)) return false;
    index = text.indexOf(term, index + 1);
  }
  return text.includes(term);
}

function mentions(text, terms) {
  return terms.some((term) => text.includes(term));
}

function mentionsPositive(text, terms) {
  return terms.some((term) => text.includes(term) && !isNegated(text, term));
}

const CATEGORY_HINTS = [
  ['laptop', ['筆記型電腦', '筆電', 'macbook', 'notebook', 'laptop']],
  ['tablet', ['平板電腦', '平板', 'ipad', 'tablet']],
  ['smartphone', ['智慧型手機', '手機', 'iphone', 'android', 'smartphone']],
  ['headphones', ['耳機', '耳罩', '耳麥', 'airpods', 'headphone', 'earbuds']],
  ['smartwatch', ['智慧手錶', '智慧手環', '運動錶', '手錶', 'apple watch', 'smartwatch', '手環']],
  ['other', ['相機', '單眼', '音響', '喇叭', '鍵盤', '滑鼠', '螢幕', '顯示器', '路由器', '印表機', '遊戲主機', 'switch', 'ps5', 'xbox', '無人機', '掃地機器人', '吸塵器', '電視', '冰箱', '冷氣', '洗衣機', '充電器', '行動電源']],
];

const MATERIAL_TERMS = [
  ['leather', ['真皮', '皮革', '皮質', '牛皮', '羊皮']],
  ['stainless_steel', ['不鏽鋼', '不銹鋼']],
  ['titanium', ['鈦金屬', '純鈦', '鈦']],
  ['glass', ['玻璃']],
  ['plastic', ['塑膠', '塑料']],
  ['aluminum', ['鋁合金', '鋁']],
  ['fabric', ['織布', '布料']],
  ['silicone', ['矽膠']],
  ['ceramic', ['陶瓷']],
  ['carbon_fiber', ['碳纖維']],
];

const COLOR_TERMS = [
  ['black', ['黑色', '黑的']],
  ['gray', ['灰色', '灰的']],
  ['white', ['白色', '白的']],
  ['blue', ['藍色', '藍的']],
  ['green', ['綠色', '綠的', '森林綠', '墨綠']],
  ['beige', ['米色', '奶茶色', '杏色']],
  ['brown', ['棕色', '咖啡色', '褐色']],
  ['pink', ['粉色', '粉紅色', '粉紅']],
  ['red', ['紅色', '紅的']],
  ['silver', ['銀色', '銀的']],
  ['yellow', ['黃色', '黃的']],
  ['purple', ['紫色', '紫的']],
  ['gold', ['金色', '金的']],
];

const FEATURE_TERMS = [
  ['waterproof', ['防水', '防塵', '抗水', 'ip68', 'ip67', 'ip54', 'ipx4', '5atm']],
  ['noise_cancelling', ['降噪', '主動降噪', '抗噪']],
  ['quick_charge', ['快充', '快速充電']],
  ['stylus', ['觸控筆', '手寫筆', 'apple pencil', 's pen', 'spen']],
  ['cellular', ['5g', 'lte', '行動網路', '行動網絡', 'esim', '蜂巢網路']],
  ['discrete_gpu', ['獨立顯卡', '獨顯', 'rtx', 'geforce']],
  ['touchscreen', ['觸控螢幕', '觸控面板', '觸控顯示', '可觸控', '觸控筆電']],
];

const SOFT_TERMS = [
  ['lightweight', ['輕便', '輕薄', '輕量', '輕盈', '不重', '很輕', '好攜帶', '方便攜帶']],
  ['performance', ['效能', '性能', '運算', '不卡', '順暢', '電競級']],
  ['battery', ['續航', '電池大', '電池持久', '電力持久']],
  ['display', ['螢幕素質', '螢幕好', '螢幕漂亮', '高刷', '高更新率', 'oled', '120hz', '144hz', '165hz', '2k', '3k', '4k']],
  ['camera', ['相機好', '相機強', '拍照好', '拍照強', '拍照效果', '相機規格']],
  ['business', ['商務', '正式', '專業']],
  ['value', ['性價比', 'cp值', 'cp 值', '划算', '便宜', '超值']],
  ['style', ['好看', '外型', '外觀', '設計感', '漂亮', '有質感']],
  ['durable', ['耐用', '耐操', '堅固', '防摔']],
  ['comfortable', ['舒適', '舒服', '好戴', '不壓耳']],
  ['large_storage', ['大容量', '容量大', '儲存空間大', '儲存大']],
  ['quiet', ['安靜', '靜音', '無風扇', '低噪音']],
  ['gift', ['送禮', '禮物', '送人']],
];

const USE_CASE_TERMS = [
  ['work', ['工作', '辦公', '辦公室', '文書', '生產力']],
  ['study', ['學習', '上課', '上學', '學校', '大學']],
  ['gaming', ['遊戲', '電競', '打game', 'gaming']],
  ['creative', ['創作', '剪輯', '設計', '繪圖', '修圖', '影音']],
  ['travel', ['旅行', '旅遊', '出國', '出差', '商旅', '搭飛機']],
  ['commute', ['通勤', '上下班']],
  ['calls', ['會議', '通話', '視訊', '線上會議', 'meeting']],
  ['fitness', ['運動', '健身', '跑步', '慢跑', '訓練']],
  ['home', ['居家', '追劇', '家庭', '娛樂', '看電影', '串流']],
  ['outdoor', ['戶外', '登山', '爬山', '露營', '健行']],
  ['photography', ['攝影', '拍照', '錄影', '拍片', 'vlog']],
];

const TARGET_TERMS = [
  ['student', ['學生', '大學生', '高中生']],
  ['office_worker', ['上班族', '通勤族']],
  ['business_person', ['商務人士', '業務', '主管', '經理']],
  ['creator', ['創作者', '設計師', '剪輯師', '攝影師', '內容創作者', 'youtuber']],
  ['gamer', ['遊戲玩家', '電競玩家', '玩家']],
  ['athlete', ['運動員', '跑者', '運動愛好者', '健身族']],
  ['traveler', ['旅行者', '旅客', '背包客']],
  ['child', ['兒童', '小孩', '小朋友', '孩子']],
  ['senior', ['長者', '老人', '銀髮族']],
];

const STYLE_TERMS = [
  ['business', ['商務', '正式']],
  ['minimalist', ['簡約', '極簡']],
  ['sporty', ['運動風', '電競風', '機能風']],
  ['casual', ['休閒']],
  ['outdoor', ['戶外', '登山']],
  ['tech', ['科技', '科技感', '極客']],
  ['vintage', ['復古']],
  ['cute', ['可愛', '療癒']],
];

function parseBudget(text) {
  const clean = text.replace(/(\d),(\d{3})/g, '$1$2');
  let budgetMax = null;
  let budgetMin = null;
  const maxPatterns = [
    /(?:預算|價格|價位|最多|不超過|低於|少於|under|below|max(?:imum)?)\D{0,10}(\d{2,8})/i,
    /(\d{2,8})\s*(?:元|塊|台幣)?\s*(?:以內|以下|內|左右)/i,
    /(?:預算|價格|價位)\D{0,6}(\d{2,8})\s*(?:元|塊|台幣)/i,
  ];
  for (const pattern of maxPatterns) {
    const match = clean.match(pattern);
    if (match) {
      budgetMax = Number(match[1]);
      break;
    }
  }
  const minPatterns = [
    /(?:至少|最低|超過|高於|above|min(?:imum)?)\D{0,8}(\d{2,8})/i,
    /(\d{2,8})\s*(?:元|塊|台幣)?\s*(?:以上|起)/i,
  ];
  for (const pattern of minPatterns) {
    const match = clean.match(pattern);
    if (match) {
      budgetMin = Number(match[1]);
      break;
    }
  }
  return { budgetMax, budgetMin };
}

export function fallbackParse(message) {
  const text = String(message || '').normalize('NFKC').toLowerCase();
  const raw = {
    category: 'unknown',
    budget_max: null,
    budget_min: null,
    quantity: 1,
    origin: 'unknown',
    target_users: [],
    must_have: [],
    soft_preferences: [],
    use_cases: [],
    styles: [],
    colors: [],
    not_material: [],
    not_origin: [],
    not_brand: [],
    not_color: [],
    semantic_query: '',
  };
  for (const [category, terms] of CATEGORY_HINTS) {
    if (terms.some((term) => text.includes(term))) {
      raw.category = category;
      break;
    }
  }
  const budget = parseBudget(text);
  raw.budget_max = budget.budgetMax;
  raw.budget_min = budget.budgetMin;
  const quantityMatch = text.match(/(?:買|要|來|共)\s*(\d{1,3})\s*(?:個|件|雙|杯|副|支|台)/);
  if (quantityMatch) raw.quantity = Math.max(1, Math.min(99, Number(quantityMatch[1])));

  for (const [key, terms] of MATERIAL_TERMS) {
    if (terms.some((term) => text.includes(term) && isNegated(text, term))) raw.not_material.push(key);
  }
  for (const [key, terms] of COLOR_TERMS) {
    for (const term of terms) {
      if (!text.includes(term)) continue;
      if (isNegated(text, term)) {
        if (!raw.not_color.includes(key)) raw.not_color.push(key);
      } else if (!raw.not_color.includes(key) && !raw.colors.includes(key)) {
        raw.colors.push(key);
      }
    }
  }
  for (const [key, terms] of FEATURE_TERMS) {
    if (terms.some((term) => text.includes(term) && !isNegated(text, term))) raw.must_have.push(key);
  }
  for (const [key, terms] of SOFT_TERMS) {
    if (terms.some((term) => text.includes(term) && !isNegated(text, term))) raw.soft_preferences.push(key);
  }
  for (const [key, terms] of USE_CASE_TERMS) {
    if (terms.some((term) => text.includes(term) && !isNegated(text, term))) raw.use_cases.push(key);
  }
  for (const [key, terms] of TARGET_TERMS) {
    if (terms.some((term) => text.includes(term))) raw.target_users.push(key);
  }
  for (const [key, terms] of STYLE_TERMS) {
    if (terms.some((term) => text.includes(term) && !isNegated(text, term))) raw.styles.push(key);
  }
  for (const [key, label] of Object.entries(ORIGINS)) {
    const variants = [label, key];
    if (key === 'taiwan') variants.push('mit', '台灣製', '臺灣');
    const mentioned = variants.some((variant) => text.includes(variant));
    if (mentioned) {
      const negated = variants.some((variant) => isNegated(text, variant));
      if (negated) raw.not_origin.push(label);
      else if (raw.origin === 'unknown') raw.origin = label;
    }
  }
  for (const brand of BRANDS) {
    if (isNegated(text, brand.toLowerCase())) raw.not_brand.push(brand.toLowerCase());
  }
  if (raw.category !== 'unknown') raw.semantic_query = CATEGORIES[raw.category]?.label || '';
  if (raw.use_cases.length) raw.semantic_query += ` ${raw.use_cases.map((key) => USE_CASES[key]?.label).join(' ')}`;
  if (raw.soft_preferences.length) raw.semantic_query += ` ${raw.soft_preferences.map((key) => SOFT_PREFERENCES[key]?.label).join(' ')}`;
  raw.semantic_query = raw.semantic_query.trim();
  return normalizeNeeds(raw);
}

/**
 * Full slot extraction:
 *  - qwen3.5:9b returns a schema-constrained free-text extraction.
 *  - clef-flash answers four controlled `choice` questions in one pass.
 *  - Results are fused, with a deterministic parser as the final fallback.
 */
export async function extractNeeds({ message, history = [], previousNeed = null, onProgress }) {
  const transcript = buildTranscript(history, message);
  const prior = previousNeed ? describeNeedsForPrompt(previousNeed) : '（無）';
  const qwenMessages = [
    { role: 'system', content: EXTRACTION_SYSTEM_PROMPT },
    {
      role: 'user',
      content: `【最近對話】\n${transcript}\n\n【目前已知需求】\n${prior}\n\n【使用者最新訊息】\n${message}\n\n請輸出更新後的完整需求 JSON。`,
    },
  ];
  const clefState = {
    conversation: transcript,
    previous_need: previousNeed ? JSON.parse(prior) : null,
    current_user_message: message,
  };
  const errors = [];
  const timings = {};
  const started = Date.now();

  // Run clef first (it is already hot from the intent check), then qwen. Running
  // the two local MLX runners concurrently causes severe GPU contention and was
  // slower than this short sequential path.
  const clefStarted = Date.now();
  let clefOutcome;
  try {
    const result = await systemOne({ state: clefState, questions: buildClefQuestions() });
    timings.classifierMs = Date.now() - clefStarted;
    onProgress?.({ stage: 'classify', status: 'done', ms: timings.classifierMs });
    clefOutcome = { ok: true, result };
  } catch (error) {
    timings.classifierMs = Date.now() - clefStarted;
    errors.push(`clef 分類失敗：${error.message}`);
    onProgress?.({ stage: 'classify', status: 'fallback', ms: timings.classifierMs, detail: error.message });
    clefOutcome = { ok: false, error };
  }

  const qwenStarted = Date.now();
  let qwenOutcome;
  try {
    const result = await chatJson({
      messages: qwenMessages,
      schema: EXTRACTION_SCHEMA,
      temperature: 0,
      maxTokens: 360,
      timeoutMs: config.extraction.timeoutMs,
    });
    timings.extractionMs = Date.now() - qwenStarted;
    onProgress?.({ stage: 'slots', status: 'done', ms: timings.extractionMs });
    qwenOutcome = { ok: true, result };
  } catch (error) {
    timings.extractionMs = Date.now() - qwenStarted;
    errors.push(`欄位抽取模型失敗：${error.message}`);
    onProgress?.({ stage: 'slots', status: 'fallback', ms: timings.extractionMs, detail: error.message });
    qwenOutcome = { ok: false, error };
  }
  let baseNeeds;
  let usedFallback = false;
  if (qwenOutcome.ok) {
    baseNeeds = normalizeNeeds(qwenOutcome.result.data);
    // qwen occasionally infers a target role from the use case ("搭飛機" ->
    // business_person). Keep only explicitly mentioned targets, or targets
    // inherited from the previous need.
    const inheritedTargets = new Set(previousNeed?.targetUsers || []);
    baseNeeds.targetUsers = baseNeeds.targetUsers.filter(
      (target) => inheritedTargets.has(target) || TARGET_MENTION_RE.test(message),
    );
  } else {
    baseNeeds = fallbackParse(message);
    usedFallback = true;
  }
  // If the schema output misses a category the deterministic parser can see,
  // keep the model's answer unless it is clearly empty.
  if (baseNeeds.category === 'unknown') {
    const heuristic = fallbackParse(message);
    if (heuristic.category !== 'unknown') baseNeeds.category = heuristic.category;
  }

  let classifier = null;
  if (clefOutcome.ok) {
    classifier = normalizeClassifier(clefOutcome.result.answers);
    baseNeeds = reconcile(baseNeeds, classifier, message);
  }

  // If qwen failed entirely, let the deterministic parser contribute the
  // remaining non-category slots too.
  if (usedFallback) {
    const heuristic = fallbackParse(message);
    const merged = { ...heuristic };
    if (baseNeeds.category !== 'unknown') merged.category = baseNeeds.category;
    baseNeeds = merged;
    if (classifier) baseNeeds = reconcile(baseNeeds, classifier, message);
  }

  // Use cases are a "stated scenario" slot. Drop scenarios qwen/clef inferred
  // from category vibes (e.g. "商務包" -> commute/office) unless the user
  // actually mentioned them or they are inherited from the previous turn.
  const inheritedUseCases = new Set(previousNeed?.useCases || []);
  baseNeeds.useCases = Object.keys(USE_CASES).filter((useCase) => {
    const match = message.match(USE_CASE_TEXT_RE[useCase] || /$^/);
    const mentioned = Boolean(match && !isNegated(message, match[0]));
    return mentioned || (inheritedUseCases.has(useCase) && baseNeeds.useCases.includes(useCase));
  });

  // Keep only preferences that were explicitly stated (or inherited). This
  // deterministic guard fixes occasional qwen confusions such as
  // "商務包" -> value, and prevents inferred scenarios from leaking into the
  // rerank rubric.
  const inheritedSoft = new Set(previousNeed?.softPreferences || []);
  const inheritedStyles = new Set(previousNeed?.styles || []);
  const modelSoft = new Set(baseNeeds.softPreferences);
  const modelStyles = new Set(baseNeeds.styles);
  baseNeeds.softPreferences = Object.keys(SOFT_PREFERENCES).filter((key) => {
    const pattern = SOFT_TEXT_RE[key];
    const match = pattern ? message.match(pattern) : null;
    const mentioned = Boolean(match && !isNegated(message, match[0]));
    return mentioned || (inheritedSoft.has(key) && modelSoft.has(key));
  });
  baseNeeds.styles = Object.keys(STYLES).filter((key) => {
    const pattern = STYLE_TEXT_RE[key];
    const match = pattern ? message.match(pattern) : null;
    const mentioned = Boolean(match && !isNegated(message, match[0]));
    return mentioned || (inheritedStyles.has(key) && modelStyles.has(key));
  });

  // Hard features are also explicit-statement slots. Keep only features the
  // user actually asked for (or that were already part of the previous need).
  const inheritedMust = new Set(previousNeed?.mustHave || []);
  const modelMust = new Set(baseNeeds.mustHave);
  baseNeeds.mustHave = Object.keys(HARD_FEATURES).filter((key) => {
    const pattern = HARD_FEATURE_TEXT_RE[key];
    const match = pattern ? message.match(pattern) : null;
    const mentioned = Boolean(match && !isNegated(message, match[0]));
    return mentioned || (inheritedMust.has(key) && modelMust.has(key));
  });

  // Country-of-origin repair. qwen occasionally returns the same country in
  // both `origin` and `not_origin` (or picks a different country for
  // "不要日本製"). The deterministic parser is conservative for explicit
  // "X製" / "不要X製" phrases, so use it to resolve these high-risk slots.
  const geography = fallbackParse(message);
  const inheritedNotOrigins = new Set(previousNeed?.notOrigins || []);
  if (geography.origin) {
    baseNeeds.origin = geography.origin;
  }
  baseNeeds.notOrigins = baseNeeds.notOrigins.filter(
    (origin) => geography.notOrigins.includes(origin) || inheritedNotOrigins.has(origin) || message.includes(origin),
  );
  for (const origin of geography.notOrigins) {
    if (!baseNeeds.notOrigins.includes(origin)) baseNeeds.notOrigins.push(origin);
  }
  if (baseNeeds.origin && baseNeeds.notOrigins.includes(baseNeeds.origin)) {
    if (geography.origin === baseNeeds.origin && !geography.notOrigins.includes(baseNeeds.origin)) {
      baseNeeds.notOrigins = baseNeeds.notOrigins.filter((origin) => origin !== baseNeeds.origin);
    } else {
      baseNeeds.origin = null;
    }
  }
  if (baseNeeds.origin) {
    baseNeeds.notOrigins = baseNeeds.notOrigins.filter((origin) => origin !== baseNeeds.origin);
  }

  return {
    needs: baseNeeds,
    extraction: {
      usedFallback,
      qwen: qwenOutcome.ok
        ? { data: qwenOutcome.result.data, raw: qwenOutcome.result.raw, timing: qwenOutcome.result.timing }
        : { error: qwenOutcome.error?.message },
      classifier: classifier
        ? Object.fromEntries(
            Object.entries(classifier).map(([key, value]) => [
              key,
              value
                ? { choice: value.choice, probability: value.probability, confidence: value.confidence }
                : null,
            ]),
          )
        : null,
      timings,
      errors,
      transcript,
    },
  };
}

export function needsSearchQuery(needs, message = '') {
  const parts = [];
  if (needs.semanticQuery) parts.push(needs.semanticQuery);
  if (needs.category !== 'unknown' && needs.category !== 'other') parts.push(CATEGORIES[needs.category]?.label || '');
  if (needs.origin) parts.push(needs.origin);
  if (needs.targetUsers.length) parts.push(needs.targetUsers.map((key) => TARGET_USERS[key]?.label).join(' '));
  if (needs.mustHave.length) parts.push(needs.mustHave.map((key) => HARD_FEATURES[key]?.label).join(' '));
  if (needs.softPreferences.length) parts.push(needs.softPreferences.map((key) => SOFT_PREFERENCES[key]?.label).join(' '));
  if (needs.useCases.length) parts.push(needs.useCases.map((key) => USE_CASES[key]?.label).join(' '));
  if (needs.styles.length) parts.push(needs.styles.map((key) => STYLES[key]).join(' '));
  if (needs.colors.length) parts.push(needs.colors.map((key) => COLORS[key]).join(' '));
  const structured = unique(parts.filter(Boolean)).join(' ');
  return [structured, message].filter(Boolean).join(' ').slice(0, 600);
}
