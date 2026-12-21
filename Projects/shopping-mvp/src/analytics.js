/**
 * First-party, consent-gated analytics.
 *
 * Privacy rules enforced here:
 *  - No raw IP is stored. The server only passes a coarse region derived from
 *    trusted edge headers (or a local/unknown bucket).
 *  - Events and purchases are written only for visitors whose latest recorded
 *    analytics consent is true.
 *  - IP-derived region is cleared when consent is withdrawn.
 *  - "Nationality" is never inferred from IP. Country/region can only be
 *    self-declared in the optional profile.
 *  - Merchant insights are aggregated and population breakdowns below the
 *    k-anonymity threshold are suppressed.
 */

export const EVENT_TYPES = new Set(['product_impression', 'product_view']);

export const PROFILE_OPTIONS = {
  gender: [
    { value: 'female', label: '女性' },
    { value: 'male', label: '男性' },
    { value: 'non_binary', label: '非二元性別' },
    { value: 'other', label: '其他' },
  ],
  ageGroup: [
    { value: 'under_18', label: '未滿 18 歲' },
    { value: '18_24', label: '18–24 歲' },
    { value: '25_34', label: '25–34 歲' },
    { value: '35_44', label: '35–44 歲' },
    { value: '45_54', label: '45–54 歲' },
    { value: '55_plus', label: '55 歲以上' },
  ],
  country: [
    '台灣', '香港', '澳門', '中國', '日本', '韓國', '新加坡', '馬來西亞', '泰國', '越南',
    '菲律賓', '印尼', '印度', '澳洲', '紐西蘭', '美國', '加拿大', '英國', '德國', '法國',
    '荷蘭', '瑞士', '義大利', '西班牙', '瑞典',
  ].map((label) => ({ value: label, label })).concat([
    { value: '其他', label: '其他' },
  ]),
};

const PROFILE_LABELS = Object.fromEntries(
  Object.entries(PROFILE_OPTIONS).map(([field, options]) => [
    field,
    Object.fromEntries(options.map((option) => [option.value, option.label])),
  ]),
);
const PROFILE_VALUES = Object.fromEntries(
  Object.entries(PROFILE_OPTIONS).map(([field, options]) => [field, new Set(options.map((option) => option.value))]),
);

const REGION_NAMES = (() => {
  try {
    return new Intl.DisplayNames(['zh-Hant'], { type: 'region' });
  } catch {
    return null;
  }
})();

export class AnalyticsError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AnalyticsError';
    this.code = code;
  }
}

export function isValidVisitorId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(value);
}

export function regionLabel(region) {
  if (!region) return '未推測';
  if (region === 'local') return '本機／內部網路';
  if (region === 'unknown') return '未知';
  if (REGION_NAMES) {
    const label = REGION_NAMES.of(region);
    if (label) return label;
  }
  return region;
}

function nowIso() {
  return new Date().toISOString();
}

function cleanProfileValue(field, value) {
  if (value === null || value === undefined || value === '') return null;
  const stringValue = String(value);
  if (!PROFILE_VALUES[field].has(stringValue)) {
    throw new AnalyticsError('INVALID_PROFILE_VALUE', `Invalid ${field} value`);
  }
  return stringValue;
}

function parseJson(text, fallback) {
  try {
    return JSON.parse(text) ?? fallback;
  } catch {
    return fallback;
  }
}

export class AnalyticsRepository {
  constructor(db) {
    this.db = db;
  }

  #visitorRow(visitorId) {
    return this.db.prepare('SELECT * FROM analytics_visitors WHERE visitor_id = ?').get(visitorId) || null;
  }

  #isConsented(visitorId) {
    const row = this.db.prepare('SELECT analytics_consent FROM analytics_visitors WHERE visitor_id = ?').get(visitorId);
    return Number(row?.analytics_consent) === 1;
  }

  #requireConsent(visitorId) {
    if (!this.#isConsented(visitorId)) {
      throw new AnalyticsError('ANALYTICS_CONSENT_REQUIRED', 'Analytics consent is required for this operation');
    }
  }

  /**
   * Records an explicit consent decision and logs it. When analytics is
   * withdrawn, the IP-derived region is erased immediately. Historical events
   * remain until the visitor deletes them or the retention window expires.
   */
  setConsent({ visitorId, analytics, policyVersion, region = null, regionSource = null }) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    const allowed = analytics === true;
    const now = nowIso();
    const regionValue = allowed ? (region || 'unknown') : null;
    const sourceValue = allowed ? (regionSource || 'none') : null;
    const upsert = this.db.prepare(`
      INSERT INTO analytics_visitors (
        visitor_id, analytics_consent, consent_updated_at, policy_version,
        ip_region, ip_region_source, ip_region_at, last_seen_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(visitor_id) DO UPDATE SET
        analytics_consent = excluded.analytics_consent,
        consent_updated_at = excluded.consent_updated_at,
        policy_version = excluded.policy_version,
        ip_region = excluded.ip_region,
        ip_region_source = excluded.ip_region_source,
        ip_region_at = excluded.ip_region_at,
        last_seen_at = excluded.last_seen_at,
        updated_at = excluded.updated_at
    `);
    const log = this.db.prepare(`
      INSERT INTO analytics_consent_log (visitor_id, analytics, policy_version, created_at)
      VALUES (?, ?, ?, ?)
    `);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      upsert.run(visitorId, allowed ? 1 : 0, now, policyVersion || null, regionValue, sourceValue, allowed ? now : null, now, now);
      log.run(visitorId, allowed ? 1 : 0, policyVersion || null, now);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return {
      visitorId,
      analytics: allowed,
      ipRegion: regionValue,
      ipRegionLabel: regionLabel(regionValue),
      ipRegionSource: sourceValue,
      consentUpdatedAt: now,
      policyVersion: policyVersion || null,
    };
  }

  getConsentState(visitorId) {
    const row = this.#visitorRow(visitorId);
    return {
      known: Boolean(row),
      analytics: Number(row?.analytics_consent) === 1,
      ipRegion: row?.ip_region || null,
      ipRegionLabel: regionLabel(row?.ip_region || null),
      consentUpdatedAt: row?.consent_updated_at || null,
    };
  }

  /** Self-declared, optional profile fields. Never inferred from behavior/IP. */
  setProfile({ visitorId, gender, ageGroup, country }) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    this.#requireConsent(visitorId);
    const cleaned = {
      gender: cleanProfileValue('gender', gender),
      ageGroup: cleanProfileValue('ageGroup', ageGroup),
      country: cleanProfileValue('country', country),
    };
    const now = nowIso();
    this.db.prepare(`
      UPDATE analytics_visitors
      SET self_gender = ?, self_age_group = ?, self_country = ?, last_seen_at = ?, updated_at = ?
      WHERE visitor_id = ?
    `).run(cleaned.gender, cleaned.ageGroup, cleaned.country, now, now, visitorId);
    return {
      gender: cleaned.gender,
      ageGroup: cleaned.ageGroup,
      country: cleaned.country,
    };
  }

  /**
   * Stores up to maxBatch product interaction events. Invalid/unsupported
   * events are ignored; nothing is stored without consent.
   */
  recordEvents(visitorId, events, { maxBatch = 20 } = {}) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    if (!Array.isArray(events)) return { accepted: 0, skipped: 'invalid_payload' };
    if (!this.#isConsented(visitorId)) return { accepted: 0, skipped: 'no_consent' };
    const now = nowIso();
    const exists = this.db.prepare('SELECT id FROM products WHERE id = ?');
    const insert = this.db.prepare(`
      INSERT INTO analytics_events (visitor_id, event_type, product_id, properties_json, created_at)
      VALUES (?, ?, ?, '{}', ?)
    `);
    let accepted = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const event of events.slice(0, maxBatch)) {
        if (!event || !EVENT_TYPES.has(event.type)) continue;
        if (typeof event.productId !== 'string' || !exists.get(event.productId)) continue;
        insert.run(visitorId, event.type, event.productId, now);
        accepted += 1;
      }
      if (accepted > 0) {
        this.db.prepare('UPDATE analytics_visitors SET last_seen_at = ?, updated_at = ? WHERE visitor_id = ?').run(now, now, visitorId);
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return { accepted };
  }

  recordPurchase({ visitorId, productId, quantity = 1 }) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    this.#requireConsent(visitorId);
    const product = this.db.prepare('SELECT id, price FROM products WHERE id = ?').get(productId);
    if (!product) throw new AnalyticsError('PRODUCT_NOT_FOUND', 'Product not found');
    const safeQuantity = Number.isInteger(quantity) ? Math.min(10, Math.max(1, quantity)) : 1;
    const now = nowIso();
    const result = this.db.prepare(`
      INSERT INTO analytics_purchases (visitor_id, product_id, quantity, unit_price, currency, purchased_at)
      VALUES (?, ?, ?, ?, 'TWD', ?)
    `).run(visitorId, productId, safeQuantity, product.price, now);
    this.db.prepare('UPDATE analytics_visitors SET last_seen_at = ?, updated_at = ? WHERE visitor_id = ?').run(now, now, visitorId);
    return {
      id: Number(result.lastInsertRowid),
      productId,
      quantity: safeQuantity,
      unitPrice: product.price,
      currency: 'TWD',
      purchasedAt: now,
    };
  }

  /** Data for the visitor's own privacy centre (not the merchant view). */
  getSelfData(visitorId, { limit = 50 } = {}) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    const safeLimit = Math.min(500, Math.max(1, Number(limit) || 50));
    const visitor = this.#visitorRow(visitorId);
    if (!visitor) {
      return {
        known: false,
        analyticsConsent: false,
        profile: { gender: null, ageGroup: null, country: null },
        ipRegion: null,
        ipRegionLabel: '未推測',
        counts: { impressions: 0, views: 0, purchases: 0, units: 0, revenue: 0, consentRecords: 0 },
        recentViews: [],
        recentImpressions: [],
        purchases: [],
        consentHistory: [],
      };
    }
    const eventCounts = this.db.prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'product_impression' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event_type = 'product_view' THEN 1 ELSE 0 END) AS views
      FROM analytics_events WHERE visitor_id = ?
    `).get(visitorId);
    const purchaseCounts = this.db.prepare(`
      SELECT COUNT(*) AS purchases, COALESCE(SUM(quantity), 0) AS units, COALESCE(SUM(quantity * unit_price), 0) AS revenue
      FROM analytics_purchases WHERE visitor_id = ?
    `).get(visitorId);
    const consentCount = this.db.prepare('SELECT COUNT(*) AS count FROM analytics_consent_log WHERE visitor_id = ?').get(visitorId);
    const recentViews = this.db.prepare(`
      SELECT e.id, e.product_id AS productId, e.created_at AS viewedAt,
             p.name, p.brand, p.category, p.price
      FROM analytics_events e LEFT JOIN products p ON p.id = e.product_id
      WHERE e.visitor_id = ? AND e.event_type = 'product_view'
      ORDER BY e.id DESC LIMIT ?
    `).all(visitorId, safeLimit);
    const recentImpressions = this.db.prepare(`
      SELECT e.id, e.product_id AS productId, e.created_at AS seenAt,
             p.name, p.brand, p.category, p.price
      FROM analytics_events e LEFT JOIN products p ON p.id = e.product_id
      WHERE e.visitor_id = ? AND e.event_type = 'product_impression'
      ORDER BY e.id DESC LIMIT ?
    `).all(visitorId, safeLimit);
    const purchases = this.db.prepare(`
      SELECT pu.id, pu.product_id AS productId, pu.quantity, pu.unit_price AS unitPrice,
             pu.currency, pu.purchased_at AS purchasedAt, p.name, p.brand, p.category
      FROM analytics_purchases pu LEFT JOIN products p ON p.id = pu.product_id
      WHERE pu.visitor_id = ? ORDER BY pu.id DESC LIMIT ?
    `).all(visitorId, safeLimit);
    const consentHistory = this.db.prepare(`
      SELECT analytics, policy_version AS policyVersion, created_at AS createdAt
      FROM analytics_consent_log WHERE visitor_id = ? ORDER BY id DESC LIMIT 8
    `).all(visitorId);
    return {
      known: true,
      analyticsConsent: Number(visitor.analytics_consent) === 1,
      profile: {
        gender: visitor.self_gender || null,
        ageGroup: visitor.self_age_group || null,
        country: visitor.self_country || null,
      },
      ipRegion: visitor.ip_region || null,
      ipRegionLabel: regionLabel(visitor.ip_region || null),
      ipRegionSource: visitor.ip_region_source || null,
      counts: {
        impressions: Number(eventCounts.impressions) || 0,
        views: Number(eventCounts.views) || 0,
        purchases: Number(purchaseCounts.purchases) || 0,
        units: Number(purchaseCounts.units) || 0,
        revenue: Number(purchaseCounts.revenue) || 0,
        consentRecords: Number(consentCount.count) || 0,
      },
      recentViews,
      recentImpressions,
      purchases,
      consentHistory,
    };
  }

  getExport(visitorId) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    const self = this.getSelfData(visitorId, { limit: 500 });
    const events = this.db.prepare(`
      SELECT id, event_type AS type, product_id AS productId, created_at AS createdAt
      FROM analytics_events WHERE visitor_id = ? ORDER BY id ASC
    `).all(visitorId);
    const purchases = this.db.prepare(`
      SELECT id, product_id AS productId, quantity, unit_price AS unitPrice, currency, purchased_at AS purchasedAt
      FROM analytics_purchases WHERE visitor_id = ? ORDER BY id ASC
    `).all(visitorId);
    return {
      exportedAt: nowIso(),
      visitorId,
      notice: 'This export contains analytics data linked to this browser visitor id. IP addresses are not stored.',
      ...self,
      events,
      purchases,
    };
  }

  /** Erases analytics data for a visitor. Chat sessions/traces are separate logs. */
  deleteVisitor(visitorId) {
    if (!isValidVisitorId(visitorId)) throw new AnalyticsError('INVALID_VISITOR', 'Invalid visitor id');
    const counts = {};
    this.db.exec('BEGIN IMMEDIATE');
    try {
      counts.events = Number(this.db.prepare('DELETE FROM analytics_events WHERE visitor_id = ?').run(visitorId).changes);
      counts.purchases = Number(this.db.prepare('DELETE FROM analytics_purchases WHERE visitor_id = ?').run(visitorId).changes);
      counts.consentLog = Number(this.db.prepare('DELETE FROM analytics_consent_log WHERE visitor_id = ?').run(visitorId).changes);
      counts.visitor = Number(this.db.prepare('DELETE FROM analytics_visitors WHERE visitor_id = ?').run(visitorId).changes);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return counts;
  }

  purgeExpired(retentionDays) {
    const days = Math.max(1, Math.floor(Number(retentionDays) || 180));
    const modifier = `-${days} days`;
    const events = Number(this.db.prepare("DELETE FROM analytics_events WHERE datetime(created_at) < datetime('now', ?)").run(modifier).changes);
    const purchases = Number(this.db.prepare("DELETE FROM analytics_purchases WHERE datetime(purchased_at) < datetime('now', ?)").run(modifier).changes);
    return { events, purchases, retentionDays: days };
  }

  /**
   * Aggregated merchant view. No individual visitor rows are returned. Buckets
   * for self-declared profile fields and coarse IP regions are suppressed when
   * their visitor count is below minCohort (default 5, minimum 3).
   */
  getInsights({ days = 30, minCohort = 5 } = {}) {
    const safeDays = Math.min(365, Math.max(1, Math.floor(Number(days) || 30)));
    const k = Math.max(3, Math.floor(Number(minCohort) || 5));
    const since = `-${safeDays} days`;

    const active = this.db.prepare(`
      SELECT COUNT(*) AS count FROM (
        SELECT e.visitor_id FROM analytics_events e
        JOIN analytics_visitors v ON v.visitor_id = e.visitor_id AND v.analytics_consent = 1
        WHERE datetime(e.created_at) >= datetime('now', ?)
        UNION
        SELECT pu.visitor_id FROM analytics_purchases pu
        JOIN analytics_visitors v ON v.visitor_id = pu.visitor_id AND v.analytics_consent = 1
        WHERE datetime(pu.purchased_at) >= datetime('now', ?)
      )
    `).get(since, since);
    const totalConsented = Number(this.db.prepare('SELECT COUNT(*) AS count FROM analytics_visitors WHERE analytics_consent = 1').get().count);
    const eventTotals = this.db.prepare(`
      SELECT
        SUM(CASE WHEN e.event_type = 'product_impression' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'product_view' THEN 1 ELSE 0 END) AS views
      FROM analytics_events e
      JOIN analytics_visitors v ON v.visitor_id = e.visitor_id AND v.analytics_consent = 1
      WHERE e.event_type IN ('product_impression', 'product_view')
        AND datetime(e.created_at) >= datetime('now', ?)
    `).get(since);
    const purchaseTotals = this.db.prepare(`
      SELECT COUNT(*) AS orders, COALESCE(SUM(pu.quantity), 0) AS units, COALESCE(SUM(pu.quantity * pu.unit_price), 0) AS revenue
      FROM analytics_purchases pu
      JOIN analytics_visitors v ON v.visitor_id = pu.visitor_id AND v.analytics_consent = 1
      WHERE datetime(pu.purchased_at) >= datetime('now', ?)
    `).get(since);

    const productRows = this.db.prepare(`
      SELECT p.id, p.name, p.brand, p.category, p.price,
             COALESCE(e.impressions, 0) AS impressions,
             COALESCE(e.views, 0) AS views,
             COALESCE(pu.orders, 0) AS orders,
             COALESCE(pu.units, 0) AS units,
             COALESCE(pu.revenue, 0) AS revenue
      FROM products p
      LEFT JOIN (
        SELECT e.product_id,
               SUM(CASE WHEN e.event_type = 'product_impression' THEN 1 ELSE 0 END) AS impressions,
               SUM(CASE WHEN e.event_type = 'product_view' THEN 1 ELSE 0 END) AS views
        FROM analytics_events e
        JOIN analytics_visitors v ON v.visitor_id = e.visitor_id AND v.analytics_consent = 1
        WHERE e.event_type IN ('product_impression', 'product_view')
          AND datetime(e.created_at) >= datetime('now', ?)
        GROUP BY e.product_id
      ) e ON e.product_id = p.id
      LEFT JOIN (
        SELECT pu.product_id, COUNT(*) AS orders, SUM(pu.quantity) AS units, SUM(pu.quantity * pu.unit_price) AS revenue
        FROM analytics_purchases pu
        JOIN analytics_visitors v ON v.visitor_id = pu.visitor_id AND v.analytics_consent = 1
        WHERE datetime(pu.purchased_at) >= datetime('now', ?)
        GROUP BY pu.product_id
      ) pu ON pu.product_id = p.id
      WHERE COALESCE(e.impressions, 0) + COALESCE(e.views, 0) + COALESCE(pu.orders, 0) > 0
    `).all(since, since).map((row) => ({
      id: row.id,
      name: row.name,
      brand: row.brand,
      category: row.category,
      price: row.price,
      impressions: Number(row.impressions) || 0,
      views: Number(row.views) || 0,
      orders: Number(row.orders) || 0,
      units: Number(row.units) || 0,
      revenue: Number(row.revenue) || 0,
    }));
    const topProducts = [...productRows]
      .sort((a, b) => b.views - a.views || b.impressions - a.impressions || b.orders - a.orders || b.revenue - a.revenue)
      .slice(0, 10);
    const categoryMap = new Map();
    for (const row of productRows) {
      const current = categoryMap.get(row.category) || { category: row.category, impressions: 0, views: 0, orders: 0, units: 0, revenue: 0 };
      current.impressions += row.impressions;
      current.views += row.views;
      current.orders += row.orders;
      current.units += row.units;
      current.revenue += row.revenue;
      categoryMap.set(row.category, current);
    }
    const categories = [...categoryMap.values()].sort((a, b) => b.views - a.views || b.orders - a.orders);

    const profileDistribution = (field, column) => {
      const rows = this.db.prepare(`
        SELECT ${column} AS value, COUNT(*) AS count
        FROM analytics_visitors
        WHERE analytics_consent = 1 AND ${column} IS NOT NULL AND ${column} <> ''
          AND datetime(last_seen_at) >= datetime('now', ?)
        GROUP BY ${column} ORDER BY count DESC, value ASC
      `).all(since);
      const visible = rows
        .map((row) => ({ value: row.value, label: PROFILE_LABELS[field][row.value] || row.value, count: Number(row.count) }))
        .filter((row) => row.count >= k);
      return {
        buckets: visible,
        suppressedBuckets: rows.length - visible.length,
        minCohort: k,
        note: `Only self-declared values with at least ${k} visitors are shown.`,
      };
    };
    const regionRows = this.db.prepare(`
      SELECT ip_region AS value, COUNT(*) AS count
      FROM analytics_visitors
      WHERE analytics_consent = 1 AND ip_region IS NOT NULL AND ip_region <> ''
        AND datetime(last_seen_at) >= datetime('now', ?)
      GROUP BY ip_region ORDER BY count DESC, value ASC
    `).all(since);
    const visibleRegions = regionRows
      .map((row) => ({ value: row.value, label: regionLabel(row.value), count: Number(row.count) }))
      .filter((row) => row.count >= k);
    const profileVisitors = Number(this.db.prepare(`
      SELECT COUNT(*) AS count FROM analytics_visitors
      WHERE analytics_consent = 1
        AND (self_gender IS NOT NULL OR self_age_group IS NOT NULL OR self_country IS NOT NULL)
        AND datetime(last_seen_at) >= datetime('now', ?)
    `).get(since).count) || 0;

    const impressions = Number(eventTotals.impressions) || 0;
    const views = Number(eventTotals.views) || 0;
    const orders = Number(purchaseTotals.orders) || 0;
    const units = Number(purchaseTotals.units) || 0;
    const revenue = Number(purchaseTotals.revenue) || 0;
    return {
      generatedAt: nowIso(),
      periodDays: safeDays,
      minCohort: k,
      totals: {
        activeVisitors: Number(active.count) || 0,
        consentedVisitors: totalConsented,
        impressions,
        views,
        orders,
        units,
        revenue,
        viewRate: impressions > 0 ? views / impressions : 0,
        purchaseRate: views > 0 ? orders / views : 0,
        profileVisitors,
      },
      topProducts,
      categories,
      demographics: {
        gender: profileDistribution('gender', 'self_gender'),
        ageGroup: profileDistribution('ageGroup', 'self_age_group'),
        country: profileDistribution('country', 'self_country'),
      },
      ipRegions: {
        buckets: visibleRegions,
        suppressedBuckets: regionRows.length - visibleRegions.length,
        minCohort: k,
        note: 'Coarse region inferred from IP at consent time, not nationality. Raw IP is never stored.',
      },
      notes: [
        'All figures are aggregates of consenting visitors only.',
        'No individual visitor IDs, raw IP addresses or raw chat messages are exposed here.',
        `Profile and region buckets with fewer than ${k} visitors are suppressed.`,
      ],
    };
  }
}

export default AnalyticsRepository;
