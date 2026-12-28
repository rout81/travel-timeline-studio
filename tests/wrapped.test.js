/**
 * Travel Wrapped — Automated Test Suite & Large-Dataset Performance Benchmark
 * Run with: node tests/wrapped.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const Geo = require('../js/wrapped/geo-gazetteer.js');
const Normalizer = require('../js/wrapped/timeline-normalizer.js');
const Analytics = require('../js/wrapped/wrapped-analytics.js');
const Insights = require('../js/wrapped/wrapped-insights.js');
const WrappedCanvas = require('../js/wrapped/wrapped-canvas.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function loadFixture(file) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', file), 'utf8'));
}

console.log('\nRunning Travel Wrapped Test Suite...\n');

// 1. Format detection & normalization across all 4 Google Maps formats
test('Normalizes Android modern semanticSegments + frequentPlaces + prior-year discovery', () => {
  const json = loadFixture('android-modern.json');
  const norm = Normalizer.normalizeTimeline(json);
  assert.strictEqual(norm.meta.format, 'android_modern_segments');
  assert.deepStrictEqual(norm.meta.availableYears, [2024, 2025]);

  const report = Analytics.analyzeTimeline(norm, '2025');
  assert.strictEqual(report.meta.yearLabel, '2025');
  assert.strictEqual(report.meta.isPartialYear, true);
  assert.strictEqual(report.meta.hasPriorYearData, true);
  assert.strictEqual(report.stats.flightsCount, 2);
  assert.ok(report.stats.totalDistanceKm.value > 3000, 'Expected > 3000 km with DEL-BLR round trip');
  assert.strictEqual(report.stats.uniqueCities.available, true);
  assert.ok(report.stats.uniqueCities.value.list.includes('Delhi'));
  assert.ok(report.stats.uniqueCities.value.list.includes('Bengaluru'));
  assert.strictEqual(report.stats.longestStayAwayFromHome.available, true);
  assert.ok(report.stats.longestStayAwayFromHome.value.days >= 4);
  assert.strictEqual(report.places.newPlacesDiscovered.available, true);
  assert.ok(report.places.newPlacesDiscovered.value.count >= 2, 'Indiranagar Loft + Blue Tokai are new in 2025');

  // Verify before-sunrise local timezone offset (+05:30 -> 4 AM) was preserved
  assert.strictEqual(report.stats.longestJourney.value.startHour, 4);
  assert.strictEqual(report.stats.longestJourney.value.tzReliable, true);

  const ins = Insights.generateInsights(report);
  assert.ok(ins.all.some(i => i.id === 'longest_journey_hour'), 'Should trigger before-sunrise insight');
});

test('Normalizes iOS modern top-level array, deduplicates journeys, tolerates malformed rows, preserves -08:00 timezone', () => {
  const json = loadFixture('ios-modern.json');
  const norm = Normalizer.normalizeTimeline(json);
  assert.strictEqual(norm.meta.format, 'ios_modern_array');
  assert.strictEqual(norm.journeys.length, 2, 'Duplicate cycling segment should be deduplicated');
  assert.ok(norm.meta.malformedCount >= 1, 'Malformed record should be counted and safely skipped');
  assert.strictEqual(norm.journeys[0].hour, 8, 'Local -08:00 hour should be 8 AM regardless of host TZ');
  assert.strictEqual(norm.journeys[1].hour, 22, 'Local -08:00 hour should be 10 PM regardless of host TZ');
  assert.strictEqual(norm.journeys[0].mode, 'walking');
  assert.strictEqual(norm.journeys[1].mode, 'cycling');

  const report = Analytics.analyzeTimeline(norm, '2025');
  // No prior year -> newPlacesDiscovered MUST be unavailable (never fabricated)
  assert.strictEqual(report.places.newPlacesDiscovered.available, false);
  // Sparse data -> should not emit weak weekday/weekend insights
  const ins = Insights.generateInsights(report);
  assert.strictEqual(ins.all.some(i => i.id === 'weekend_vs_weekday_km'), false);
});

test('Normalizes Legacy Semantic Location History (London -> Paris Eurostar) across two countries', () => {
  const json = loadFixture('legacy-semantic.json');
  const norm = Normalizer.normalizeTimeline(json);
  assert.strictEqual(norm.meta.format, 'legacy_semantic');
  const report = Analytics.analyzeTimeline(norm, '2025');
  assert.strictEqual(report.stats.uniqueCountries.available, true);
  assert.ok(report.stats.uniqueCountries.value.list.includes('United Kingdom'));
  assert.ok(report.stats.uniqueCountries.value.list.includes('France'));
  assert.strictEqual(report.stats.topTransportMode.available, true);
  assert.strictEqual(report.places.mostFrequentNeighbourhood.available, true);
});

test('Normalizes Legacy Records.json raw GPS pings honestly (marks transport mode unavailable)', () => {
  const json = loadFixture('legacy-records.json');
  const norm = Normalizer.normalizeTimeline(json);
  assert.strictEqual(norm.meta.format, 'legacy_records');
  assert.strictEqual(norm.meta.isRawGpsOnly, true);
  assert.ok(norm.journeys.length >= 1, 'Should extract movement segments from raw pings');
  assert.ok(norm.visits.length >= 1, 'Should extract >= 15 min stationary dwells');

  const report = Analytics.analyzeTimeline(norm, '2025');
  assert.strictEqual(report.stats.topTransportMode.available, false, 'Raw GPS must NOT fabricate transport mode');
  assert.strictEqual(report.stats.totalJourneys.provenance, 'inferred');
  assert.strictEqual(report.stats.uniqueCities.value.list.includes('Mumbai'), true);
});

test('Spatial clustering merges nearby GPS jitter instead of counting every coordinate separately', () => {
  const visits = [];
  const baseMs = Date.parse('2025-06-01T10:00:00+05:30');
  for (let i = 0; i < 40; i++) {
    // 40 visits jittering within ~45m of the same café
    visits.push({
      id: `v_${i}`,
      startMs: baseMs + i * 86400000,
      endMs: baseMs + i * 86400000 + 3600000,
      startTzOffsetMin: 330,
      durationMs: 3600000,
      lat: 12.9716 + (i % 5) * 0.0001,
      lng: 77.5946 + (i % 4) * 0.0001,
      name: i === 0 ? 'Third Wave Coffee' : '',
      address: '',
      placeId: '',
      semanticType: 'unknown',
      sourceKind: 'semantic',
      year: 2025,
      month: 5,
      day: (i % 28) + 1,
      dayOfWeek: i % 7,
      hour: 10,
      dateKey: `2025-06-${String((i % 28) + 1).padStart(2, '0')}`,
      tzReliable: true
    });
  }
  const clusters = Analytics.clusterVisits(visits);
  assert.strictEqual(clusters.length, 1, 'All 40 jittered visits within ~45m should merge into 1 cluster');
  assert.strictEqual(clusters[0].visitCount, 40);
  assert.strictEqual(clusters[0].displayName, 'Third Wave Coffee');
});

test('Never fabricates cities/countries for unmatched mid-ocean coordinates', () => {
  const m = Geo.matchCityCountry(0.5, -140.2);
  assert.strictEqual(m, null);
  const norm = Normalizer.normalizeTimeline([
    {
      startTime: '2025-04-01T10:00:00Z',
      endTime: '2025-04-01T10:30:00Z',
      activity: { start: 'geo:0.5,-140.2', end: 'geo:0.55,-140.2', topCandidate: { type: 'ferry' } }
    }
  ]);
  const report = Analytics.analyzeTimeline(norm, '2025');
  assert.strictEqual(report.stats.uniqueCities.available, false);
  assert.strictEqual(report.stats.uniqueCountries.available, false);
});

test('Deterministic Travel Personality classifies archetypes consistently', () => {
  const base = Date.parse('2025-01-04T09:00:00+05:30'); // Saturday
  const segments = [];
  // Build a Frequent Flyer dataset (8 international & domestic flights)
  const pairs = [
    [[28.56, 77.10], [51.47, -0.45]],
    [[51.47, -0.45], [40.64, -73.78]],
    [[40.64, -73.78], [28.56, 77.10]],
    [[28.56, 77.10], [1.35, 103.82]],
    [[1.35, 103.82], [35.67, 139.65]],
    [[35.67, 139.65], [28.56, 77.10]]
  ];
  pairs.forEach((p, idx) => {
    segments.push({
      startTime: new Date(base + idx * 15 * 86400000).toISOString(),
      endTime: new Date(base + idx * 15 * 86400000 + 6 * 3600000).toISOString(),
      activity: { start: `geo:${p[0][0]},${p[0][1]}`, end: `geo:${p[1][0]},${p[1][1]}`, topCandidate: { type: 'flying' } }
    });
  });
  const norm = Normalizer.normalizeTimeline({ semanticSegments: segments });
  const r1 = Analytics.analyzeTimeline(norm, '2025');
  const r2 = Analytics.analyzeTimeline(norm, '2025');
  assert.strictEqual(r1.personality.id, 'frequent_flyer');
  assert.deepStrictEqual(r1.personality, r2.personality, 'Personality must be 100% deterministic');
  assert.strictEqual(r1.personality.breakdown.length, 8, 'Should return transparent scores for all 8 archetypes');
});

test('Renders all 10 WrappedCanvas slides and continuous video frames without errors', () => {
  const norm = Normalizer.normalizeTimeline(loadFixture('android-modern.json'));
  const report = Analytics.analyzeTimeline(norm, '2025');
  report.insights = Insights.generateInsights(report);

  const mockCtx = {
    save() {}, restore() {}, clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    closePath() {}, fill() {}, stroke() {}, arc() {}, clip() {}, translate() {}, quadraticCurveTo() {},
    setLineDash() {}, fillText() {},
    measureText(s) { return { width: String(s || '').length * 14 }; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; }
  };

  for (let i = 0; i < WrappedCanvas.SLIDE_DEFS.length; i++) {
    WrappedCanvas.renderSlide(mockCtx, report, i, 0.5, { customHandle: '@explorer' });
    WrappedCanvas.renderSlide(mockCtx, report, i, 1.0, { customHandle: '@explorer' });
  }
  const totalDur = WrappedCanvas.getTotalVideoDuration();
  assert.ok(totalDur >= 30 && totalDur <= 50);
  for (let t = 0; t <= totalDur; t += 1.5) {
    WrappedCanvas.renderVideoFrame(mockCtx, report, t, { customHandle: '@explorer' });
  }
});

test('Existing index.html scripts parse cleanly with static CSS and lazy Travel Wrapped integration', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1);
  scripts.forEach(m => new Function(m[1]));
  assert.ok(!html.includes('cdn.tailwindcss.com'), 'Tailwind CDN runtime should be replaced with precompiled css/studio.css');
  assert.ok(html.includes('css/studio.css'));
  assert.ok(html.includes('loadWrappedApp'));
  assert.ok(html.includes('btnOpenWrappedSidebar'));
  assert.ok(html.includes('btnOpenWrappedStage'));
});

test('Performance benchmark: 150,000-record Records.json normalizes & analyzes under 2.5s', () => {
  const N = 150000;
  const locations = new Array(N);
  const startMs = Date.parse('2025-01-01T06:00:00Z');
  for (let i = 0; i < N; i++) {
    const day = Math.floor(i / 410);
    const phase = i % 410;
    const moving = phase > 200 && phase < 240;
    const lat = 28.6139 + (moving ? (phase - 200) * 0.002 : (phase % 3) * 0.00005);
    const lng = 77.2090 + (moving ? (phase - 200) * 0.0015 : (phase % 2) * 0.00005);
    locations[i] = {
      latitudeE7: Math.round(lat * 1e7),
      longitudeE7: Math.round(lng * 1e7),
      timestampMs: String(startMs + day * 86400000 + phase * 180000)
    };
  }

  const t0 = Date.now();
  const norm = Normalizer.normalizeTimeline({ locations });
  const report = Analytics.analyzeTimeline(norm, '2025');
  report.insights = Insights.generateInsights(report);
  const elapsedMs = Date.now() - t0;

  console.log(`     [Benchmark] 150,000 raw GPS records -> ${norm.journeys.length} journeys, ${report.stats.totalPlacesVisited.value} clustered places in ${elapsedMs} ms`);
  assert.ok(elapsedMs < 2500, `Expected < 2500ms, took ${elapsedMs}ms`);
  assert.ok(report.stats.totalDistanceKm.value > 100);
});

test('SEO assets, metadata, Open Graph, JSON-LD, robots.txt, and sitemap.xml are valid', () => {
  const rootDir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(html.includes('<meta name="description"'), 'meta description missing');
  assert.ok(html.includes('<link rel="canonical" href="https://travel.satyaranjan.me/"'), 'canonical missing');
  assert.ok(html.includes('property="og:image" content="https://travel.satyaranjan.me/og-image.jpg"'), 'og:image missing');
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'), 'twitter:card missing');

  const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'JSON-LD script missing');
  const ld = JSON.parse(ldMatch[1]);
  assert.ok(Array.isArray(ld['@graph']) && ld['@graph'].length >= 2);
  assert.ok(ld['@graph'].some(item => item['@type'] === 'WebApplication'));
  assert.ok(ld['@graph'].some(item => item['@type'] === 'FAQPage' && item.mainEntity.length >= 4));

  for (const asset of ['robots.txt', 'sitemap.xml', 'site.webmanifest', 'favicon.svg', 'og-image.jpg', 'apple-touch-icon.png', 'icon-512.png']) {
    const p = path.join(rootDir, asset);
    assert.ok(fs.existsSync(p) && fs.statSync(p).size > 0, `Missing SEO asset: ${asset}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'site.webmanifest'), 'utf8'));
  assert.ok(manifest.name && manifest.icons.length >= 2);
  const robots = fs.readFileSync(path.join(rootDir, 'robots.txt'), 'utf8');
  assert.ok(robots.includes('Sitemap: https://travel.satyaranjan.me/sitemap.xml'));
  const sitemap = fs.readFileSync(path.join(rootDir, 'sitemap.xml'), 'utf8');
  assert.ok(sitemap.includes('<loc>https://travel.satyaranjan.me/</loc>'));
});

if (process.exitCode) {
  console.error('\nSome tests FAILED.');
  process.exit(1);
} else {
  console.log(`\nAll ${passed} Travel Wrapped tests PASSED!\n`);
}
