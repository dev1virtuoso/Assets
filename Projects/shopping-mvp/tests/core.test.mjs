import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS } from '../src/catalog.js';
import { ProductRepository } from '../src/database.js';
import { applyHardFilters, checkProduct, findNearMisses } from '../src/filters.js';
import { tokenize, BM25Index } from '../src/retrieval.js';
import { fallbackParse, emptyNeeds, normalizeNeeds } from '../src/slots.js';
import { guardAnswer, fallbackAnswer } from '../src/generation.js';

function needs(partial) {
  return { ...emptyNeeds(), ...partial };
}

test('CJK tokenizer emits unigrams and bigrams', () => {
  const tokens = tokenize('防水筆電觸控螢幕 laptop');
  assert.ok(tokens.includes('防水'));
  assert.ok(tokens.includes('筆電'));
  assert.ok(tokens.includes('觸控'));
  assert.ok(tokens.includes('laptop'));
});

test('BM25 ranks a laptop first for a laptop query', () => {
  const index = new BM25Index(PRODUCTS.map((product) => ({ id: product.id, text: product.searchText })));
  const results = index.search('輕便 商務 筆電 觸控螢幕');
  assert.ok(results.length > 0);
  const top = PRODUCTS.find((product) => product.id === results[0].id);
  assert.equal(top.category, 'laptop');
});

test('SQLite repository seeds, persists and SQL-filters tech products', () => {
  const repository = new ProductRepository({ databasePath: ':memory:' });
  repository.init();
  assert.equal(repository.count(), 42);
  assert.deepEqual(repository.countsByCategory(), {
    headphones: 8, laptop: 10, smartphone: 10, smartwatch: 8, tablet: 6,
  });
  const under20k = repository.query({ category: 'smartphone', maxPrice: 20000, inStockOnly: true });
  assert.ok(under20k.length >= 2);
  for (const product of under20k) {
    assert.equal(product.category, 'smartphone');
    assert.ok(product.price <= 20000);
    assert.ok(product.stock > 0);
    assert.ok(product.featureLabels.length > 0);
  }
  const asus = repository.query({ brand: 'asus', category: 'laptop' });
  assert.ok(asus.some((product) => product.name.includes('Zenbook')));
  repository.close();
});

test('hard filters apply category, budget, stock and exclusions with SQL-seeded products', () => {
  const repository = new ProductRepository({ databasePath: ':memory:' });
  repository.init();
  const products = repository.list();
  repository.close();
  const query = needs({
    category: 'laptop',
    budgetMax: 40000,
    notOrigins: ['中國'],
  });
  const { matched } = applyHardFilters(products, query);
  assert.equal(matched.length, 2);
  for (const product of matched) {
    assert.equal(product.category, 'laptop');
    assert.ok(product.price <= 40000);
    assert.notEqual(product.origin, '中國');
    assert.ok(product.stock > 0);
  }
});

test('an impossible hard requirement yields zero matches and near misses with reasons', () => {
  const query = needs({ category: 'laptop', budgetMax: 20000, mustHave: ['discrete_gpu'] });
  const { matched } = applyHardFilters(PRODUCTS, query);
  assert.equal(matched.length, 0);
  const near = findNearMisses(PRODUCTS, query);
  assert.ok(near.length > 0);
  assert.ok(near.some((item) => item.unmet.some((reason) => reason.key === 'must:discrete_gpu')));
  assert.ok(near.every((item) => checkProduct(item.product, query).ok === false));
});

test('material exclusion is reported explicitly', () => {
  const leatherWatch = PRODUCTS.find((product) => product.id === 'watch-08');
  const result = checkProduct(leatherWatch, needs({ category: 'smartwatch', notMaterials: ['leather'] }));
  assert.equal(result.ok, false);
  assert.ok(result.unmet.some((item) => item.key === 'not:material:leather'));
});

test('deterministic parser returns controlled tech slot ids', () => {
  const parsed = fallbackParse('想找 30,000 元以內的防水手機，不要中國製，要快充');
  assert.equal(parsed.category, 'smartphone');
  assert.equal(parsed.budgetMax, 30000);
  assert.deepEqual(parsed.mustHave, ['waterproof', 'quick_charge']);
  assert.deepEqual(parsed.notOrigins, ['中國']);
  assert.equal(parsed.origin, null);
});

test('deterministic parser distinguishes required and excluded country of origin', () => {
  const madeInJapan = fallbackParse('想找日本製的筆電，預算 50,000 元');
  assert.equal(madeInJapan.origin, '日本');
  assert.deepEqual(madeInJapan.notOrigins, []);
  const notChina = fallbackParse('不要中國製的筆電，預算 50,000 元');
  assert.equal(notChina.origin, null);
  assert.deepEqual(notChina.notOrigins, ['中國']);
});

test('needs normalisation keeps only controlled ids and clamps quantity', () => {
  const normalized = normalizeNeeds({
    category: 'laptop',
    budget_max: '45000',
    quantity: 500,
    must_have: ['touchscreen', 'not_a_real_feature'],
    not_material: ['plastic', 'stone'],
    target_users: ['student'],
  });
  assert.equal(normalized.category, 'laptop');
  assert.equal(normalized.budgetMax, 45000);
  assert.equal(normalized.quantity, 99);
  assert.deepEqual(normalized.mustHave, ['touchscreen']);
  assert.deepEqual(normalized.notMaterials, ['plastic']);
  assert.deepEqual(normalized.targetUsers, ['student']);
});

test('answer guard blocks invented products, prices and no-match language in a recommendation', () => {
  const candidate = PRODUCTS.find((product) => product.id === 'phone-05');
  const good = '在符合條件的款式中，我最推薦 Google Pixel 8，售價 NT$18,900，現貨 18 件，拍照與續航表現均衡。';
  assert.equal(guardAnswer({ answer: good, candidates: [candidate], needs: needs({ budgetMax: 20000 }), mode: 'recommend', catalogProducts: PRODUCTS }).ok, true);
  assert.equal(guardAnswer({
    answer: '目前沒有完全符合所有條件的商品，最接近的選項是 Google Pixel 8。',
    candidates: [candidate],
    needs: needs({ budgetMax: 20000 }),
    mode: 'recommend',
    catalogProducts: PRODUCTS,
  }).ok, false);
  assert.equal(guardAnswer({
    answer: '推薦你買 Samsung Galaxy S24，售價 NT$24,900，功能完整。',
    candidates: [candidate],
    needs: needs({ budgetMax: 30000 }),
    mode: 'recommend',
    catalogProducts: PRODUCTS,
  }).ok, false);
  assert.equal(guardAnswer({
    answer: 'Google Pixel 8 售價 NT$12,345，非常划算，值得買。',
    candidates: [candidate],
    needs: needs({ budgetMax: 20000 }),
    mode: 'recommend',
    catalogProducts: PRODUCTS,
  }).ok, false);
  assert.equal(guardAnswer({
    answer: '目前有三款 Pixel 8 完全符合你的條件，售價 NT$18,900。',
    candidates: [candidate],
    needs: needs({ budgetMax: 20000 }),
    mode: 'recommend',
    catalogProducts: PRODUCTS,
  }).ok, false);
  const twoLaptops = ['laptop-08', 'laptop-03'].map((id) => PRODUCTS.find((product) => product.id === id));
  assert.equal(guardAnswer({
    answer: '目前 Prestige 13 AI Evo 是唯一符合所有硬條件的選擇，值得推薦。',
    candidates: twoLaptops,
    needs: needs({ budgetMax: 40000 }),
    mode: 'recommend',
    catalogProducts: PRODUCTS,
  }).ok, false);
  assert.equal(guardAnswer({
    answer: '目前沒有完全符合所有條件的商品，最接近的選項是 Google Pixel 8，但它尚未符合預算條件。',
    candidates: [candidate],
    needs: needs({ budgetMax: 15000 }),
    mode: 'no_match',
    catalogProducts: PRODUCTS,
  }).ok, true);
});

test('fallback answer discloses unmet conditions for near matches', () => {
  const answer = fallbackAnswer({
    mode: 'no_match',
    candidates: [{
      brand: 'Apple',
      name: 'iPad (第 10 代, 64GB, Wi-Fi)',
      price: 11900,
      stock: 22,
      unmet: [{ label: '材質', detail: '含皮革' }],
      evaluations: [],
    }],
    needs: needs({}),
  });
  assert.match(answer, /沒有完全符合所有條件/);
  assert.match(answer, /含皮革/);
});
