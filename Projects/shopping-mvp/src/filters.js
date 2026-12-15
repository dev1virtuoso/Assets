import {
  CATEGORIES,
  COLORS,
  HARD_FEATURES,
  MATERIALS,
  SOFT_PREFERENCES,
  STYLES,
  TARGET_USERS,
  USE_CASES,
} from './vocab.js';

export function formatTWD(value) {
  if (value === null || value === undefined) return '—';
  return `NT$${Number(value).toLocaleString('zh-TW')}`;
}

/**
 * Hard constraints are the only filters allowed to remove a product from the
 * result set. Soft preferences are scored later by clef-flash.
 */
export function compileHardConstraints(needs) {
  const constraints = [];
  if (needs.category !== 'unknown' && needs.category !== 'other') {
    constraints.push({ key: 'category', label: '品類', value: CATEGORIES[needs.category].label, kind: 'require' });
  }
  if (needs.budgetMax !== null) {
    constraints.push({ key: 'budgetMax', label: '預算上限', value: formatTWD(needs.budgetMax), kind: 'require' });
  }
  if (needs.budgetMin !== null) {
    constraints.push({ key: 'budgetMin', label: '預算下限', value: formatTWD(needs.budgetMin), kind: 'require' });
  }
  if (needs.origin) constraints.push({ key: 'origin', label: '產地', value: needs.origin, kind: 'require' });
  if (needs.quantity > 1) {
    constraints.push({ key: 'quantity', label: '數量', value: `${needs.quantity} 件現貨`, kind: 'require' });
  }
  for (const key of needs.mustHave) {
    constraints.push({ key: `must:${key}`, label: '必要條件', value: HARD_FEATURES[key]?.label || key, kind: 'require' });
  }
  for (const key of needs.colors) {
    constraints.push({ key: `color:${key}`, label: '顏色', value: COLORS[key] || key, kind: 'require' });
  }
  for (const key of needs.notMaterials) {
    constraints.push({ key: `not:material:${key}`, label: '排除材質', value: MATERIALS[key]?.label || key, kind: 'exclude' });
  }
  for (const label of needs.notOrigins) {
    constraints.push({ key: `not:origin:${label}`, label: '排除產地', value: label, kind: 'exclude' });
  }
  for (const brand of needs.notBrands) {
    constraints.push({ key: `not:brand:${brand}`, label: '排除品牌', value: brand, kind: 'exclude' });
  }
  for (const key of needs.notColors) {
    constraints.push({ key: `not:color:${key}`, label: '排除顏色', value: COLORS[key] || key, kind: 'exclude' });
  }
  return constraints;
}

export function compileSoftPreferences(needs) {
  const preferences = [];
  for (const key of needs.softPreferences) {
    preferences.push({ key: `soft:${key}`, label: SOFT_PREFERENCES[key]?.label || key, kind: 'soft' });
  }
  for (const key of needs.useCases) {
    preferences.push({ key: `use:${key}`, label: USE_CASES[key]?.label || key, kind: 'use_case' });
  }
  for (const key of needs.styles) {
    if (needs.softPreferences.includes(key)) continue;
    preferences.push({ key: `style:${key}`, label: STYLES[key] || key, kind: 'style' });
  }
  for (const key of needs.targetUsers) {
    preferences.push({ key: `target:${key}`, label: TARGET_USERS[key]?.label || key, kind: 'target_user' });
  }
  return preferences;
}

/**
 * Evaluate one product against the hard constraints. Returns every unmet
 * condition so near-misses can explain themselves instead of being hidden.
 */
export function checkProduct(product, needs) {
  const unmet = [];
  if (needs.category !== 'unknown' && needs.category !== 'other' && product.category !== needs.category) {
    unmet.push({ key: 'category', label: '品類', detail: `品類為${product.categoryLabel}` });
  }
  if (product.stock < needs.quantity) {
    unmet.push({ key: 'stock', label: '庫存', detail: `現貨僅 ${product.stock} 件` });
  }
  if (needs.budgetMax !== null && product.price > needs.budgetMax) {
    unmet.push({ key: 'budgetMax', label: '預算', detail: `價格 ${formatTWD(product.price)}，超出 ${formatTWD(needs.budgetMax)}` });
  }
  if (needs.budgetMin !== null && product.price < needs.budgetMin) {
    unmet.push({ key: 'budgetMin', label: '預算', detail: `價格 ${formatTWD(product.price)}，低於下限 ${formatTWD(needs.budgetMin)}` });
  }
  if (needs.origin && product.origin !== needs.origin) {
    unmet.push({ key: 'origin', label: '產地', detail: `產地為${product.origin}，非${needs.origin}` });
  }
  for (const key of needs.notMaterials) {
    if (product.materials.includes(key)) {
      unmet.push({ key: `not:material:${key}`, label: '材質', detail: `含${MATERIALS[key]?.label || key}` });
    }
  }
  for (const origin of needs.notOrigins) {
    if (product.origin === origin) {
      unmet.push({ key: `not:origin:${origin}`, label: '產地', detail: `產地為${origin}` });
    }
  }
  for (const brand of needs.notBrands) {
    const productBrand = product.brand.toLowerCase();
    if (productBrand === brand || productBrand.includes(brand) || brand.includes(productBrand)) {
      unmet.push({ key: `not:brand:${brand}`, label: '品牌', detail: `品牌為${product.brand}` });
    }
  }
  for (const key of needs.notColors) {
    if (product.colors.includes(key)) {
      unmet.push({ key: `not:color:${key}`, label: '顏色', detail: `有${COLORS[key] || key}配色` });
    }
  }
  if (needs.colors.length && !needs.colors.some((key) => product.colors.includes(key))) {
    unmet.push({
      key: 'colors',
      label: '顏色',
      detail: `沒有${needs.colors.map((key) => COLORS[key] || key).join('、')}配色`,
    });
  }
  for (const key of needs.mustHave) {
    if (!product.features.includes(key)) {
      unmet.push({ key: `must:${key}`, label: '必要條件', detail: `缺少${HARD_FEATURES[key]?.label || key}` });
    }
  }
  return { ok: unmet.length === 0, unmet };
}

export function applyHardFilters(products, needs) {
  const matched = [];
  const rejected = [];
  for (const product of products) {
    const check = checkProduct(product, needs);
    if (check.ok) matched.push(product);
    else rejected.push({ product, unmet: check.unmet });
  }
  return { matched, rejected };
}

/**
 * For "no exact match" cases, keep a small set of closest products from the
 * requested category, ranked by how many hard constraints they satisfy. They
 * are always returned as near-misses, never as exact matches.
 */
export function findNearMisses(products, needs, { limit = 5 } = {}) {
  if (needs.category === 'unknown' || needs.category === 'other') return [];
  return products
    .filter((product) => product.category === needs.category && product.stock >= needs.quantity)
    .map((product) => {
      const { unmet } = checkProduct(product, needs);
      return { product, unmet, unmetCount: unmet.length };
    })
    .sort(
      (a, b) =>
        a.unmetCount - b.unmetCount ||
        b.product.rating - a.product.rating ||
        a.product.price - b.product.price,
    )
    .slice(0, limit);
}

export function hardConstraintCountLabel(needs) {
  return compileHardConstraints(needs).length;
}
