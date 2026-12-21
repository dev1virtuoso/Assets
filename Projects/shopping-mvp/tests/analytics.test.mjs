import test from 'node:test';
import assert from 'node:assert/strict';
import { ProductRepository } from '../src/database.js';
import { AnalyticsError, AnalyticsRepository, isValidVisitorId } from '../src/analytics.js';
import { coarseRegionFromRequest } from '../server.js';
import { PRODUCTS } from '../src/catalog.js';

function makeRepos() {
  const products = new ProductRepository({ databasePath: ':memory:' });
  products.init();
  const analytics = new AnalyticsRepository(products.db);
  return { products, analytics };
}

const laptopPremium = PRODUCTS.find((product) => product.id === 'laptop-08');
const laptopMid = PRODUCTS.find((product) => product.id === 'laptop-03');

test('analytics events and purchases require explicit consent', () => {
  const { products, analytics } = makeRepos();
  const visitor = 'visitor-0001';
  assert.equal(isValidVisitorId(visitor), true);
  assert.deepEqual(
    analytics.recordEvents(visitor, [{ type: 'product_view', productId: laptopPremium.id }]),
    { accepted: 0, skipped: 'no_consent' },
  );
  assert.throws(
    () => analytics.recordPurchase({ visitorId: visitor, productId: laptopPremium.id }),
    (error) => error instanceof AnalyticsError && error.code === 'ANALYTICS_CONSENT_REQUIRED',
  );
  const state = analytics.setConsent({
    visitorId: visitor,
    analytics: true,
    policyVersion: 'test',
    region: 'TW',
    regionSource: 'cloudflare',
  });
  assert.equal(state.analytics, true);
  assert.equal(state.ipRegion, 'TW');
  const result = analytics.recordEvents(visitor, [
    { type: 'product_impression', productId: laptopPremium.id },
    { type: 'product_view', productId: laptopPremium.id },
    { type: 'unknown_event', productId: laptopPremium.id },
    { type: 'product_view', productId: 'not-a-product' },
  ]);
  assert.equal(result.accepted, 2);
  const purchase = analytics.recordPurchase({ visitorId: visitor, productId: laptopPremium.id, quantity: 2 });
  assert.equal(purchase.unitPrice, laptopPremium.price);
  assert.equal(purchase.quantity, 2);
  const self = analytics.getSelfData(visitor);
  assert.equal(self.known, true);
  assert.equal(self.analyticsConsent, true);
  assert.equal(self.ipRegion, 'TW');
  assert.equal(self.counts.impressions, 1);
  assert.equal(self.counts.views, 1);
  assert.equal(self.counts.purchases, 1);
  assert.equal(self.counts.units, 2);
  assert.equal(self.recentViews[0].productId, laptopPremium.id);
  assert.equal(self.purchases[0].unitPrice, laptopPremium.price);
  products.close();
});

test('withdrawing consent stops new analytics writes and removes IP region', () => {
  const { products, analytics } = makeRepos();
  const visitor = 'visitor-0002';
  analytics.setConsent({ visitorId: visitor, analytics: true, region: 'HK', regionSource: 'cloudflare' });
  analytics.recordEvents(visitor, [{ type: 'product_view', productId: laptopMid.id }]);
  analytics.recordPurchase({ visitorId: visitor, productId: laptopMid.id });
  analytics.setConsent({ visitorId: visitor, analytics: false });
  const self = analytics.getSelfData(visitor);
  assert.equal(self.analyticsConsent, false);
  assert.equal(self.ipRegion, null);
  assert.equal(self.counts.views, 1);
  assert.deepEqual(
    analytics.recordEvents(visitor, [{ type: 'product_view', productId: laptopMid.id }]),
    { accepted: 0, skipped: 'no_consent' },
  );
  assert.throws(
    () => analytics.recordPurchase({ visitorId: visitor, productId: laptopMid.id }),
    (error) => error instanceof AnalyticsError && error.code === 'ANALYTICS_CONSENT_REQUIRED',
  );
  products.close();
});

test('self-declared profile requires consent and deletion removes all analytics rows', () => {
  const { products, analytics } = makeRepos();
  const visitor = 'visitor-0003';
  assert.throws(
    () => analytics.setProfile({ visitorId: visitor, gender: 'female', ageGroup: '25_34', country: '台灣' }),
    (error) => error instanceof AnalyticsError && error.code === 'ANALYTICS_CONSENT_REQUIRED',
  );
  analytics.setConsent({ visitorId: visitor, analytics: true, region: 'TW', regionSource: 'cloudflare' });
  analytics.recordEvents(visitor, [{ type: 'product_view', productId: laptopPremium.id }]);
  analytics.recordPurchase({ visitorId: visitor, productId: laptopPremium.id });
  const profile = analytics.setProfile({ visitorId: visitor, gender: 'female', ageGroup: '25_34', country: '台灣' });
  assert.deepEqual(profile, { gender: 'female', ageGroup: '25_34', country: '台灣' });
  assert.throws(
    () => analytics.setProfile({ visitorId: visitor, gender: 'not-valid', ageGroup: '25_34', country: '台灣' }),
    (error) => error instanceof AnalyticsError && error.code === 'INVALID_PROFILE_VALUE',
  );
  const exported = analytics.getExport(visitor);
  assert.equal(exported.events.length, 1);
  assert.equal(exported.purchases.length, 1);
  assert.equal(exported.profile.gender, 'female');
  const removed = analytics.deleteVisitor(visitor);
  assert.equal(removed.events, 1);
  assert.equal(removed.purchases, 1);
  assert.equal(removed.visitor, 1);
  assert.equal(removed.consentLog, 1);
  assert.equal(analytics.getSelfData(visitor).known, false);
  products.close();
});

test('insights are aggregated and suppress small profile/region cohorts', () => {
  const { products, analytics } = makeRepos();
  const visitors = Array.from({ length: 9 }, (_, index) => `visitor-${String(index + 1).padStart(4, '0')}`);
  for (let index = 0; index < 8; index += 1) {
    const visitor = visitors[index];
    const isTw = index < 6;
    analytics.setConsent({
      visitorId: visitor,
      analytics: true,
      region: isTw ? 'TW' : 'HK',
      regionSource: 'cloudflare',
    });
    analytics.setProfile({
      visitorId: visitor,
      gender: index < 5 ? 'female' : 'male',
      ageGroup: index < 5 ? '25_34' : '35_44',
      country: index < 5 ? '台灣' : index === 5 ? '其他' : '香港',
    });
    analytics.recordEvents(visitor, [
      { type: 'product_impression', productId: laptopPremium.id },
      { type: 'product_impression', productId: laptopMid.id },
      { type: 'product_view', productId: index < 5 ? laptopPremium.id : laptopMid.id },
    ]);
  }
  analytics.recordPurchase({ visitorId: visitors[0], productId: laptopPremium.id, quantity: 1 });
  analytics.recordPurchase({ visitorId: visitors[1], productId: laptopPremium.id, quantity: 2 });

  // A visitor who opted in and then withdrew must not contribute to insights.
  analytics.setConsent({ visitorId: visitors[8], analytics: true, region: 'US', regionSource: 'cloudflare' });
  analytics.recordEvents(visitors[8], [{ type: 'product_view', productId: laptopPremium.id }]);
  analytics.recordPurchase({ visitorId: visitors[8], productId: laptopPremium.id });
  analytics.setConsent({ visitorId: visitors[8], analytics: false });

  const insights = analytics.getInsights({ days: 30, minCohort: 3 });
  assert.equal(insights.totals.activeVisitors, 8);
  assert.equal(insights.totals.consentedVisitors, 8);
  assert.equal(insights.totals.impressions, 16);
  assert.equal(insights.totals.views, 8);
  assert.equal(insights.totals.orders, 2);
  assert.equal(insights.totals.units, 3);
  assert.equal(insights.totals.revenue, laptopPremium.price * 3);
  assert.equal(insights.topProducts[0].id, laptopPremium.id);
  assert.equal(insights.topProducts[0].views, 5);
  assert.equal(insights.topProducts[0].orders, 2);
  assert.equal(insights.topProducts[1].id, laptopMid.id);
  assert.equal(insights.topProducts[1].views, 3);
  assert.deepEqual(
    insights.demographics.gender.buckets.map((bucket) => [bucket.value, bucket.count]),
    [['female', 5], ['male', 3]],
  );
  assert.deepEqual(
    insights.demographics.country.buckets.map((bucket) => [bucket.value, bucket.count]),
    [['台灣', 5]],
  );
  assert.equal(insights.demographics.country.suppressedBuckets, 2);
  assert.deepEqual(
    insights.ipRegions.buckets.map((bucket) => [bucket.value, bucket.count]),
    [['TW', 6]],
  );
  assert.equal(insights.ipRegions.suppressedBuckets, 1);
  assert.equal(insights.minCohort, 3);
  // The floor is enforced even if a caller asks for a weaker threshold.
  const weaker = analytics.getInsights({ days: 30, minCohort: 1 });
  assert.equal(weaker.minCohort, 3);
  assert.equal(weaker.ipRegions.buckets.length, 1);
  const serialized = JSON.stringify(insights);
  assert.equal(serialized.includes('visitor-'), false);
  assert.equal(serialized.includes(laptopPremium.id), true);
  products.close();
});

test('coarse region is derived from edge headers or local/unknown buckets without storing IP', () => {
  assert.deepEqual(
    coarseRegionFromRequest({ headers: { 'cf-ipcountry': 'tw' }, socket: { remoteAddress: '127.0.0.1' } }),
    { region: 'TW', source: 'cloudflare' },
  );
  assert.deepEqual(
    coarseRegionFromRequest({ headers: {}, socket: { remoteAddress: '::1' } }),
    { region: 'local', source: 'local-network' },
  );
  assert.deepEqual(
    coarseRegionFromRequest({ headers: {}, socket: { remoteAddress: '8.8.8.8' } }),
    { region: 'unknown', source: 'unresolved' },
  );
});
