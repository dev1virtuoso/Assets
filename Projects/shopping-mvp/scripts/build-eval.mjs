#!/usr/bin/env node
/**
 * Builds a deterministic, labelled offline evaluation set for Shopping MVP.
 * The labels are derived from the same controlled vocabulary and hard-filter
 * rules the product uses, so the set is useful for regression testing the
 * extraction + retrieval pipeline — not for claiming human-annotated accuracy.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProductRepository } from '../src/database.js';
import { applyHardFilters } from '../src/filters.js';
import { emptyNeeds } from '../src/slots.js';
import { CATEGORIES, COLORS, HARD_FEATURES, MATERIALS, ORIGINS, SOFT_PREFERENCES, TARGET_USERS, USE_CASES } from '../src/vocab.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'data', 'eval_set.jsonl');
const META_OUTPUT = path.join(ROOT, 'data', 'eval_set.meta.json');
const repository = new ProductRepository();
repository.init();
const PRODUCTS = repository.list();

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

const random = mulberry32(20261215);
const pick = (items) => items[Math.floor(random() * items.length)];
const chance = (probability) => random() < probability;
const pickSome = (items, max) => {
  const count = Math.min(items.length, Math.floor(random() * (max + 1)));
  return items.slice().sort(() => random() - 0.5).slice(0, count);
};

const CATEGORY_CONFIG = {
  laptop: {
    measure: '台',
    budgets: [20000, 25000, 30000, 35000, 40000, 50000, 60000, 80000],
    must: [['quick_charge', '快充'], ['touchscreen', '觸控螢幕'], ['cellular', '5G 行動網路'], ['discrete_gpu', '獨立顯卡']],
    soft: [['lightweight', '輕便'], ['performance', '效能強'], ['battery', '長續航'], ['display', '螢幕素質好'], ['value', '性價比高'], ['business', '商務感'], ['durable', '耐用']],
    useCases: [['work', '工作辦公'], ['study', '學習'], ['creative', '創作剪輯'], ['gaming', '遊戲'], ['travel', '旅行'], ['calls', '會議通話'], ['home', '居家娛樂']],
    targets: [['student', '學生'], ['office_worker', '上班族'], ['business_person', '商務人士'], ['creator', '創作者'], ['gamer', '遊戲玩家']],
    excludeMaterials: [['plastic', '塑膠'], ['aluminum', '鋁合金'], ['carbon_fiber', '碳纖維'], ['glass', '玻璃']],
    colors: [['black', '黑色'], ['gray', '灰色'], ['silver', '銀色'], ['blue', '藍色'], ['white', '白色']],
  },
  smartphone: {
    measure: '支',
    budgets: [10000, 15000, 20000, 25000, 30000, 45000],
    must: [['waterproof', '防水'], ['quick_charge', '快充'], ['cellular', '5G 行動網路'], ['stylus', '觸控筆']],
    soft: [['lightweight', '輕便'], ['performance', '效能強'], ['battery', '長續航'], ['display', '螢幕素質好'], ['camera', '拍照好'], ['value', '性價比高'], ['style', '外觀好看']],
    useCases: [['work', '工作辦公'], ['study', '學習'], ['gaming', '遊戲'], ['creative', '創作剪輯'], ['travel', '旅行'], ['commute', '通勤'], ['photography', '攝影拍照'], ['calls', '會議通話']],
    targets: [['student', '學生'], ['office_worker', '上班族'], ['business_person', '商務人士'], ['creator', '創作者'], ['gamer', '遊戲玩家'], ['traveler', '旅行者'], ['senior', '長者']],
    excludeMaterials: [['plastic', '塑膠'], ['glass', '玻璃'], ['titanium', '鈦金屬']],
    colors: [['black', '黑色'], ['gray', '灰色'], ['white', '白色'], ['blue', '藍色'], ['green', '綠色'], ['pink', '粉色'], ['purple', '紫色'], ['red', '紅色'], ['silver', '銀色'], ['yellow', '黃色']],
  },
  headphones: {
    measure: '副',
    budgets: [2000, 3000, 5000, 8000, 10000, 12000, 16000],
    must: [['noise_cancelling', '降噪'], ['quick_charge', '快充'], ['waterproof', '防水']],
    soft: [['lightweight', '輕便'], ['battery', '長續航'], ['comfortable', '配戴舒適'], ['quiet', '安靜'], ['value', '性價比高'], ['style', '外觀好看'], ['business', '商務感']],
    useCases: [['commute', '通勤'], ['travel', '旅行'], ['work', '工作辦公'], ['study', '學習'], ['calls', '會議通話'], ['fitness', '運動健身'], ['home', '居家娛樂']],
    targets: [['student', '學生'], ['office_worker', '上班族'], ['business_person', '商務人士'], ['traveler', '旅行者'], ['athlete', '運動愛好者'], ['creator', '創作者']],
    excludeMaterials: [['plastic', '塑膠'], ['leather', '皮革'], ['fabric', '織布'], ['aluminum', '鋁合金']],
    colors: [['black', '黑色'], ['white', '白色'], ['silver', '銀色'], ['blue', '藍色'], ['gray', '灰色'], ['beige', '米色'], ['green', '綠色']],
  },
  smartwatch: {
    measure: '支',
    budgets: [4000, 8000, 10000, 15000, 20000, 30000],
    must: [['waterproof', '防水'], ['quick_charge', '快充'], ['cellular', '5G 行動網路']],
    soft: [['lightweight', '輕便'], ['battery', '長續航'], ['display', '螢幕素質好'], ['value', '性價比高'], ['business', '商務感'], ['durable', '耐用'], ['style', '外觀好看'], ['comfortable', '配戴舒適']],
    useCases: [['fitness', '運動健身'], ['work', '工作辦公'], ['home', '居家娛樂'], ['outdoor', '戶外活動'], ['travel', '旅行'], ['calls', '會議通話'], ['commute', '通勤']],
    targets: [['student', '學生'], ['office_worker', '上班族'], ['business_person', '商務人士'], ['athlete', '運動愛好者'], ['traveler', '旅行者'], ['senior', '長者']],
    excludeMaterials: [['leather', '皮革'], ['plastic', '塑膠'], ['silicone', '矽膠'], ['aluminum', '鋁合金'], ['titanium', '鈦金屬']],
    colors: [['black', '黑色'], ['silver', '銀色'], ['gold', '金色'], ['gray', '灰色'], ['white', '白色'], ['blue', '藍色'], ['pink', '粉色'], ['green', '綠色'], ['beige', '米色']],
  },
  tablet: {
    measure: '台',
    budgets: [8000, 10000, 12000, 15000, 20000, 25000, 30000, 45000],
    must: [['stylus', '觸控筆'], ['cellular', '5G 行動網路'], ['quick_charge', '快充'], ['waterproof', '防水']],
    soft: [['lightweight', '輕便'], ['performance', '效能強'], ['battery', '長續航'], ['display', '螢幕素質好'], ['value', '性價比高'], ['large_storage', '儲存容量大'], ['durable', '耐用']],
    useCases: [['study', '學習'], ['work', '工作辦公'], ['creative', '創作剪輯'], ['home', '居家娛樂'], ['travel', '旅行'], ['gaming', '遊戲'], ['calls', '會議通話']],
    targets: [['student', '學生'], ['office_worker', '上班族'], ['creator', '創作者'], ['child', '兒童'], ['business_person', '商務人士']],
    excludeMaterials: [['plastic', '塑膠'], ['glass', '玻璃'], ['aluminum', '鋁合金']],
    colors: [['black', '黑色'], ['silver', '銀色'], ['blue', '藍色'], ['green', '綠色'], ['gray', '灰色'], ['beige', '米色'], ['pink', '粉色'], ['purple', '紫色'], ['yellow', '黃色']],
  },
};

const CATEGORY_LABELS = Object.fromEntries(Object.entries(CATEGORIES).map(([key, value]) => [key, value.label]));

function makeNeed(partial = {}) {
  return { ...emptyNeeds(), ...partial };
}

function buildMessage(config, fields) {
  const intros = ['我想找', '幫我找', '想請你推薦', '最近想買', '想挑', '正在找'];
  const parts = [];
  parts.push(`${pick(intros)}一${config.measure}${fields.categoryLabel}`);
  if (fields.budgetMax !== null) {
    const budgetTemplates = [
      `預算 ${fields.budgetMax.toLocaleString('en-US')} 元以內`,
      `${fields.budgetMax.toLocaleString('en-US')} 元以內`,
    ];
    parts.push(pick(budgetTemplates));
  }
  if (fields.targetLabel) parts.push(`要給${fields.targetLabel}使用`);
  if (fields.origin) parts.push(`要${fields.origin}製的`);
  if (fields.colorLabel) parts.push(`想要${fields.colorLabel}的`);
  if (fields.mustLabels.length) {
    parts.push(fields.mustLabels.length === 1
      ? `一定要${fields.mustLabels[0]}`
      : `一定要${fields.mustLabels.slice(0, -1).join('、')}和${fields.mustLabels.at(-1)}`);
  }
  if (fields.softLabels.length) {
    parts.push(fields.softLabels.length === 1
      ? `希望${fields.softLabels[0]}`
      : `希望${fields.softLabels.slice(0, -1).join('、')}和${fields.softLabels.at(-1)}`);
  }
  if (fields.useCaseLabels.length) {
    parts.push(fields.useCaseLabels.length === 1
      ? `主要用於${fields.useCaseLabels[0]}`
      : `主要用於${fields.useCaseLabels.slice(0, -1).join('、')}和${fields.useCaseLabels.at(-1)}`);
  }
  if (fields.notMaterialLabel) parts.push(`不要${fields.notMaterialLabel}`);
  if (fields.notOriginLabel) parts.push(`不要${fields.notOriginLabel}製`);
  if (fields.notBrand) parts.push(`不要 ${fields.notBrand} 品牌`);
  if (fields.notColorLabel) parts.push(`不要${fields.notColorLabel}`);
  return `${parts.join('，')}。`;
}

function buildShoppingCase(index, category) {
  const config = CATEGORY_CONFIG[category];
  const chosen = {
    category,
    budgetMax: chance(0.82) ? pick(config.budgets) : null,
    origin: null,
    targetUsers: [],
    mustHave: [],
    softPreferences: [],
    useCases: [],
    colors: [],
    notMaterials: [],
    notOrigins: [],
    notBrands: [],
    notColors: [],
    styles: [],
    semanticQuery: '',
  };
  if (chance(0.22)) chosen.targetUsers = [pick(config.targets)[0]];
  if (chance(0.12)) {
    const origins = [...new Set(PRODUCTS.filter((product) => product.category === category).map((product) => product.origin))];
    chosen.origin = pick(origins);
  }
  if (chance(0.12)) chosen.colors = [pick(config.colors)[0]];
  if (chance(0.42)) {
    const count = chance(0.35) ? 2 : 1;
    chosen.mustHave = pickSome(config.must, count).map(([key]) => key);
  }
  if (chance(0.62)) {
    const count = chance(0.35) ? 2 : 1;
    chosen.softPreferences = pickSome(config.soft, count).map(([key]) => key);
  }
  if (chance(0.54)) {
    const count = chance(0.3) ? 2 : 1;
    chosen.useCases = pickSome(config.useCases, count).map(([key]) => key);
  }
  if (chance(0.28)) chosen.notMaterials = [pick(config.excludeMaterials)[0]];
  if (chance(0.12)) chosen.notOrigins = [pick(['中國', '越南', '日本', '台灣'])];
  if (chance(0.08)) {
    const brands = [...new Set(PRODUCTS.filter((product) => product.category === category).map((product) => product.brand))];
    chosen.notBrands = [pick(brands).toLowerCase()];
  }
  if (chance(0.1)) chosen.notColors = [pick(config.colors)[0]];

  // Avoid the "only category" path unless this is an explicit clarification case.
  const hasAnyRequirement = chosen.budgetMax !== null
    || chosen.softPreferences.length || chosen.useCases.length || chosen.targetUsers.length
    || chosen.mustHave.length || chosen.origin || chosen.colors.length
    || chosen.notMaterials.length || chosen.notOrigins.length || chosen.notBrands.length || chosen.notColors.length;
  if (!hasAnyRequirement) {
    chosen.softPreferences = [pick(config.soft)[0]];
  }

  const expectedNeed = makeNeed(chosen);
  const { matched } = applyHardFilters(PRODUCTS, expectedNeed);
  const expected = {
    intent: true,
    category,
    budgetMax: chosen.budgetMax,
    budgetMin: null,
    origin: chosen.origin,
    targetUsers: chosen.targetUsers,
    mustHave: chosen.mustHave,
    softPreferences: chosen.softPreferences,
    useCases: chosen.useCases,
    styles: [],
    colors: chosen.colors,
    notMaterials: chosen.notMaterials,
    notOrigins: chosen.notOrigins,
    notBrands: chosen.notBrands,
    notColors: chosen.notColors,
    mode: matched.length ? 'recommend' : 'no_match',
    eligibleIds: matched.map((product) => product.id),
  };
  const lookup = (options, key) => options.find(([value]) => value === key)?.[1];
  const message = buildMessage(config, {
    categoryLabel: CATEGORY_LABELS[category],
    budgetMax: expected.budgetMax,
    targetLabel: lookup(config.targets, expected.targetUsers[0]),
    origin: expected.origin,
    colorLabel: lookup(config.colors, expected.colors[0]),
    mustLabels: expected.mustHave.map((key) => lookup(config.must, key) || HARD_FEATURES[key].label),
    softLabels: expected.softPreferences.map((key) => lookup(config.soft, key) || SOFT_PREFERENCES[key].label),
    useCaseLabels: expected.useCases.map((key) => USE_CASES[key].label),
    notMaterialLabel: lookup(config.excludeMaterials, expected.notMaterials[0]),
    notOriginLabel: expected.notOrigins[0],
    notBrand: expected.notBrands[0] ? PRODUCTS.find((product) => product.brand.toLowerCase() === expected.notBrands[0])?.brand : null,
    notColorLabel: lookup(config.colors, expected.notColors[0]),
  });
  return {
    id: `eval-${String(index).padStart(4, '0')}`,
    group: expected.mode,
    message,
    expected,
    expectedNeedSummary: {
      budgetMax: expected.budgetMax,
      eligibleCount: matched.length,
    },
  };
}

function buildClarifyCase(index, category) {
  const config = CATEGORY_CONFIG[category];
  const intros = ['我想買', '幫我找', '想找', '想挑', '最近想買'];
  const messages = [
    `${pick(intros)}一${config.measure}${CATEGORY_LABELS[category]}。`,
    `${pick(intros)}一${config.measure}${CATEGORY_LABELS[category]}，預算和用途都還沒想好。`,
    `${pick(intros)}一${config.measure}${CATEGORY_LABELS[category]}，可以先幫我看看嗎？`,
  ];
  return {
    id: `eval-${String(index).padStart(4, '0')}`,
    group: 'clarify',
    message: pick(messages),
    expected: {
      intent: true,
      category,
      budgetMax: null,
      budgetMin: null,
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
      mode: 'clarify',
      eligibleIds: [],
    },
  };
}

const NON_SHOPPING = [
  '你好，今天過得怎麼樣？',
  '早安！最近好嗎？',
  '謝謝你的幫忙，辛苦了。',
  '請問我的訂單什麼時候會到？',
  '我想了解退貨流程。',
  '發票可以補開嗎？',
  '你們的客服電話是多少？',
  '我上個月買的耳機壞了，可以維修嗎？',
  '請問保固需要註冊嗎？',
  '可以幫我查一下物流進度嗎？',
  '我想取消訂單。',
  '你們有實體門市嗎？',
  '幫我寫一首關於秋天的詩。',
  '今天台北的天氣如何？',
  '最近有什麼好看的電影？',
  '給我一句生日祝福。',
  '我想學英文，有什麼建議？',
  '你喜歡吃什麼？',
  '這個週末適合去哪走走？',
  '可以講個笑話嗎？',
  '我睡不著，怎麼辦？',
  '如何養成早起的習慣？',
  '幫我規劃三天兩夜的台東行程。',
  '請問你們的公司地址在哪裡？',
  '我的會員點數要怎麼查？',
  '付款方式有哪些？',
  '可以開統編嗎？',
  '我有收到商品了，謝謝。',
  '包裝可以再環保一點嗎？',
  '你們幾點打烊？',
  '請問這個職缺還有在招募嗎？',
  '幫我翻譯這句話。',
  '今天股市表現如何？',
  '我想問一下咖啡怎麼沖比較好喝。',
  '這個問題有點難，你可以再解釋一次嗎？',
  '祝你週末愉快。',
  '我想請你幫我寫一封感謝信。',
];

function nonShoppingCase(index, message) {
  return {
    id: `eval-${String(index).padStart(4, '0')}`,
    group: 'no_intent',
    message,
    expected: {
      intent: false,
      category: 'unknown',
      budgetMax: null,
      budgetMin: null,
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
      mode: 'no_intent',
      eligibleIds: [],
    },
  };
}

async function main() {
  const rows = [];
  let index = 1;
  for (const message of NON_SHOPPING) {
    rows.push(nonShoppingCase(index, message));
    index += 1;
  }
  const categories = Object.keys(CATEGORY_CONFIG);
  const clarifyCounts = { laptop: 4, smartphone: 4, headphones: 4, smartwatch: 3, tablet: 3 };
  for (const category of categories) {
    for (let i = 0; i < clarifyCounts[category]; i += 1) {
      rows.push(buildClarifyCase(index, category));
      index += 1;
    }
  }
  while (rows.length < 240) {
    rows.push(buildShoppingCase(index, pick(categories)));
    index += 1;
  }
  // Interleave modes so an unsampled prefix is not dominated by one group.
  const grouped = Object.groupBy(rows, (row) => row.group);
  const mixed = [];
  const keys = Object.keys(grouped);
  let cursor = 0;
  while (mixed.length < rows.length) {
    let added = false;
    for (const key of keys) {
      if (grouped[key][cursor]) {
        mixed.push(grouped[key][cursor]);
        added = true;
      }
    }
    cursor += 1;
    if (!added) break;
  }
  const groupCounts = {};
  const categoryCounts = {};
  for (const row of mixed) {
    groupCounts[row.group] = (groupCounts[row.group] || 0) + 1;
    categoryCounts[row.expected.category] = (categoryCounts[row.expected.category] || 0) + 1;
  }
  await fs.mkdir(path.dirname(OUTPUT), { recursive: true });
  await fs.writeFile(OUTPUT, mixed.map((row) => JSON.stringify(row)).join('\n') + '\n', 'utf8');
  await fs.writeFile(META_OUTPUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    datasetSize: mixed.length,
    groupCounts,
    categoryCounts,
    seed: 20261215,
    note: 'Synthetic labelled regression set generated from the controlled vocabulary and catalogue metadata.',
  }, null, 2), 'utf8');
  console.log(`Wrote ${mixed.length} cases to ${OUTPUT}`);
  console.log('Groups:', groupCounts);
  console.log('Categories:', categoryCounts);
  console.log('Non-shopping:', grouped.no_intent.length, 'Clarify:', grouped.clarify.length);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
