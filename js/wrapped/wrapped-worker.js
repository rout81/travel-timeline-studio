/**
 * Travel Wrapped — Dedicated Web Worker
 * Offloads JSON normalization, clustering, analytics, and insight generation
 * off the main UI thread so 100k+ Records.json files stay silky smooth.
 */
/* global importScripts, self */
'use strict';

importScripts(
  './geo-gazetteer.js',
  './timeline-normalizer.js',
  './wrapped-analytics.js',
  './wrapped-insights.js'
);

let cachedNormalized = null;
let cachedGlitchFilter = true;

self.onmessage = function (e) {
  const msg = e.data || {};
  const { id, type } = msg;

  try {
    if (type === 'PARSE_AND_ANALYZE') {
      const jsonObj = typeof msg.rawText === 'string' ? JSON.parse(msg.rawText) : msg.json;
      cachedGlitchFilter = msg.glitchFilter !== false;
      cachedNormalized = self.TravelWrappedNormalizer.normalizeTimeline(jsonObj, {
        glitchFilter: cachedGlitchFilter
      });
      const report = self.TravelWrappedAnalytics.analyzeTimeline(cachedNormalized, msg.selectedYear || 'ALL');
      report.insights = self.TravelWrappedInsights.generateInsights(report);
      self.postMessage({
        id,
        ok: true,
        report,
        meta: cachedNormalized.meta
      });
      return;
    }

    if (type === 'ANALYZE_YEAR') {
      if (!cachedNormalized) {
        self.postMessage({ id, ok: false, error: 'No cached timeline in worker' });
        return;
      }
      const report = self.TravelWrappedAnalytics.analyzeTimeline(cachedNormalized, msg.selectedYear || 'ALL');
      report.insights = self.TravelWrappedInsights.generateInsights(report);
      self.postMessage({
        id,
        ok: true,
        report,
        meta: cachedNormalized.meta
      });
      return;
    }

    if (type === 'CLEAR') {
      cachedNormalized = null;
      self.postMessage({ id, ok: true });
    }
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: (err && (err.reason || err.message)) || 'Wrapped analytics worker error'
    });
  }
};
