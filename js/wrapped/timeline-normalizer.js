/**
 * Travel Wrapped — Unified Timeline Parser & Normalization Layer
 * Converts Android, iOS, Legacy Semantic, and Legacy Records.json exports
 * into a single deterministic, timezone-aware, provenance-tagged internal model.
 * 100% Client-Side • UMD (Browser / Worker / Node)
 */
(function (root, factory) {
  const geo =
    typeof module === 'object' && module.exports
      ? require('./geo-gazetteer.js')
      : root.TravelWrappedGeo;
  const api = factory(geo);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TravelWrappedNormalizer = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (Geo) {
  'use strict';

  const { isValidLatLng, haversineKm, computePolylineKm, simplifyPolyline } = Geo;

  const MIN_VALID_YEAR = 2005;
  const MAX_VALID_YEAR = 2100;

  /**
   * Parse timestamp string/number and preserve explicit ISO timezone offset (minutes east of UTC).
   * Preserving original offset ensures hour-of-day/weekday reflects local time where the user was.
   */
  function parseTimestampInfo(val) {
    if (val == null) return null;
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return null;
      return { ms: val, tzOffsetMin: null };
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;
      if (/^\d+$/.test(trimmed)) {
        const ms = Number(trimmed);
        return Number.isFinite(ms) ? { ms, tzOffsetMin: null } : null;
      }
      const ms = Date.parse(trimmed);
      if (!Number.isFinite(ms)) return null;

      // Extract explicit ISO-8601 offset: +05:30, -08:00, +0530, or Z
      let tzOffsetMin = null;
      const tzMatch = trimmed.match(/([+-])(\d{2}):?(\d{2})$/);
      if (tzMatch) {
        const sign = tzMatch[1] === '+' ? 1 : -1;
        tzOffsetMin = sign * (parseInt(tzMatch[2], 10) * 60 + parseInt(tzMatch[3], 10));
      } else if (/Z$/i.test(trimmed)) {
        tzOffsetMin = 0;
      }
      return { ms, tzOffsetMin };
    }
    return null;
  }

  /**
   * Convert UTC epoch ms + optional recorded offset into local calendar components.
   * When an explicit ISO offset was present in the JSON, uses that exact offset (timezone-safe).
   * When offset is absent (e.g. raw epoch ms), falls back to approximate solar longitude offset
   * if coordinates are provided, or JS Date local components.
   */
  function getLocalParts(ms, tzOffsetMin, fallbackLng) {
    if (Number.isFinite(tzOffsetMin)) {
      const shifted = new Date(ms + tzOffsetMin * 60000);
      return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth(), // 0..11
        day: shifted.getUTCDate(),    // 1..31
        dayOfWeek: shifted.getUTCDay(), // 0=Sun..6=Sat
        hour: shifted.getUTCHours(),
        minute: shifted.getUTCMinutes(),
        dateKey: `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`,
        tzReliable: true
      };
    }
    if (Number.isFinite(fallbackLng)) {
      // Approximate solar timezone (rounded to nearest 30 min) for legacy epoch-only records
      const approxOffsetMin = Math.round((fallbackLng / 15) * 2) * 30;
      const shifted = new Date(ms + approxOffsetMin * 60000);
      return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth(),
        day: shifted.getUTCDate(),
        dayOfWeek: shifted.getUTCDay(),
        hour: shifted.getUTCHours(),
        minute: shifted.getUTCMinutes(),
        dateKey: `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`,
        tzReliable: false
      };
    }
    const d = new Date(ms);
    return {
      year: d.getFullYear(),
      month: d.getMonth(),
      day: d.getDate(),
      dayOfWeek: d.getDay(),
      hour: d.getHours(),
      minute: d.getMinutes(),
      dateKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      tzReliable: false
    };
  }

  function parseGeoString(str) {
    if (!str || typeof str !== 'string') return null;
    if (str.startsWith('geo:')) {
      const parts = str.slice(4).split(',');
      const lat = parseFloat(parts[0]);
      const lng = parseFloat(parts[1]);
      if (isValidLatLng(lat, lng)) return [lat, lng];
    }
    const cleaned = str.replace(/°/g, '').split(',');
    if (cleaned.length >= 2) {
      const lat = parseFloat(cleaned[0]);
      const lng = parseFloat(cleaned[1]);
      if (isValidLatLng(lat, lng)) return [lat, lng];
    }
    return null;
  }

  function parseE7Point(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (typeof obj.latitudeE7 === 'number' && typeof obj.longitudeE7 === 'number') {
      const lat = obj.latitudeE7 / 1e7;
      const lng = obj.longitudeE7 / 1e7;
      if (isValidLatLng(lat, lng)) return [lat, lng];
    }
    if (typeof obj.latE7 === 'number' && typeof obj.lngE7 === 'number') {
      const lat = obj.latE7 / 1e7;
      const lng = obj.lngE7 / 1e7;
      if (isValidLatLng(lat, lng)) return [lat, lng];
    }
    if (typeof obj.lat === 'number' && typeof obj.lng === 'number') {
      if (isValidLatLng(obj.lat, obj.lng)) return [obj.lat, obj.lng];
    }
    return null;
  }

  function normalizeTransportMode(rawType) {
    if (!rawType || typeof rawType !== 'string') return 'unknown';
    const t = rawType.toLowerCase().replace(/[\s-]+/g, '_');
    if (t.includes('fly') || t.includes('plane') || t.includes('air')) return 'flying';
    if (t.includes('walk') || t.includes('foot')) return 'walking';
    if (t.includes('run') || t.includes('jog')) return 'running';
    if (t.includes('cycl') || t.includes('bik') && !t.includes('motor')) return 'cycling';
    if (t.includes('motor') || t.includes('scooter') || t.includes('two_wheeler')) return 'motorcycle';
    if (t.includes('train') || t.includes('rail') || t.includes('subway') || t.includes('metro') || t.includes('tram')) return 'train';
    if (t.includes('bus') || t.includes('coach')) return 'bus';
    if (t.includes('ferry') || t.includes('boat') || t.includes('sail')) return 'ferry';
    if (t.includes('transit')) return 'transit';
    if (t.includes('car') || t.includes('driv') || t.includes('vehicle') || t.includes('taxi')) return 'driving';
    if (t.includes('still') || t.includes('unknown')) return 'unknown';
    return 'unknown';
  }

  function normalizeSemanticType(raw) {
    if (!raw || typeof raw !== 'string') return 'unknown';
    const s = raw.toUpperCase();
    if (s.includes('INFERRED_HOME')) return 'inferred_home';
    if (s.includes('HOME')) return 'home';
    if (s.includes('INFERRED_WORK')) return 'inferred_work';
    if (s.includes('WORK')) return 'work';
    if (s.includes('SEARCHED')) return 'searched';
    return 'unknown';
  }

  function cleanTextName(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (trimmed.length < 2) return '';
    if (/^geo:|^-?\d+(\.\d+)?\s*[,°]\s*-?\d+(\.\d+)?/.test(trimmed)) return '';
    return trimmed;
  }

  function lowerBound(arr, targetMs) {
    let lo = 0;
    let hi = arr.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].ms < targetMs) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /**
   * Detect the Google Maps Timeline export format.
   */
  function detectFormat(json) {
    if (!json || typeof json !== 'object') return null;

    if (Array.isArray(json)) {
      const sample = json.slice(0, 60);
      const hasModern = sample.some(
        el => el && typeof el === 'object' && ('visit' in el || 'activity' in el || 'timelinePath' in el || 'startTime' in el)
      );
      if (hasModern) return 'ios_modern_array';
      return null;
    }

    if (Array.isArray(json.semanticSegments)) return 'android_modern_segments';
    if (Array.isArray(json.timelineObjects)) return 'legacy_semantic';
    if (Array.isArray(json.locations)) return 'legacy_records';
    return null;
  }

  /**
   * Normalize any supported Google Maps Timeline JSON into the unified internal model.
   * Pure function: never mutates the input object.
   */
  function normalizeTimeline(json, options = {}) {
    const enableGlitchFilter = options.glitchFilter !== false;
    const format = detectFormat(json);

    if (!format) {
      throw {
        code: 'NOT_TIMELINE',
        title: 'Unrecognized Timeline Format',
        reason: 'The JSON does not match Android Timeline, iOS Timeline, Legacy Semantic, or Records.json structure.'
      };
    }

    const rawJourneys = [];
    const visits = [];
    const breadcrumbs = [];
    const frequentPlaces = [];
    const warnings = [];
    let malformedCount = 0;

    if (format === 'legacy_semantic') {
      const items = json.timelineObjects;
      for (let i = 0; i < items.length; i++) {
        const obj = items[i];
        if (!obj || typeof obj !== 'object') { malformedCount++; continue; }

        if (obj.activitySegment) {
          const seg = obj.activitySegment;
          const sInfo = parseTimestampInfo(seg.duration?.startTimestamp || seg.duration?.startTimestampMs);
          const eInfo = parseTimestampInfo(seg.duration?.endTimestamp || seg.duration?.endTimestampMs);
          const startPt = parseE7Point(seg.startLocation);
          const endPt = parseE7Point(seg.endLocation);
          if (!sInfo || !startPt || !endPt) { malformedCount++; continue; }

          const endMs = eInfo && eInfo.ms >= sInfo.ms ? eInfo.ms : sInfo.ms + 600000;
          const pts = [startPt];
          if (Array.isArray(seg.waypointPath?.waypoints)) {
            for (const wp of seg.waypointPath.waypoints) {
              const p = parseE7Point(wp);
              if (p) pts.push(p);
            }
          } else if (Array.isArray(seg.simplifiedRawPath?.points)) {
            for (const rp of seg.simplifiedRawPath.points) {
              const p = parseE7Point(rp);
              if (p) pts.push(p);
            }
          }
          pts.push(endPt);

          const rawMode = seg.activityType || seg.activities?.[0]?.activityType || '';
          const reportedMeters = typeof seg.distance === 'number' && seg.distance > 0 ? seg.distance : null;

          rawJourneys.push({
            startMs: sInfo.ms,
            endMs,
            startTzOffsetMin: sInfo.tzOffsetMin,
            endTzOffsetMin: eInfo ? eInfo.tzOffsetMin : sInfo.tzOffsetMin,
            mode: normalizeTransportMode(rawMode),
            modeMeasured: !!rawMode && normalizeTransportMode(rawMode) !== 'unknown',
            reportedKm: reportedMeters ? reportedMeters / 1000 : null,
            pts: pts.length > 2 ? simplifyPolyline(pts, 0.001) : pts,
            sourceKind: 'semantic'
          });
        } else if (obj.placeVisit) {
          const pv = obj.placeVisit;
          const sInfo = parseTimestampInfo(pv.duration?.startTimestamp || pv.duration?.startTimestampMs);
          const eInfo = parseTimestampInfo(pv.duration?.endTimestamp || pv.duration?.endTimestampMs);
          const pt = parseE7Point(pv.location);
          if (!sInfo || !pt) { malformedCount++; continue; }

          const endMs = eInfo && eInfo.ms >= sInfo.ms ? eInfo.ms : sInfo.ms;
          visits.push({
            id: `v_${visits.length}`,
            startMs: sInfo.ms,
            endMs,
            startTzOffsetMin: sInfo.tzOffsetMin,
            durationMs: Math.max(0, endMs - sInfo.ms),
            lat: pt[0],
            lng: pt[1],
            name: cleanTextName(pv.location?.name),
            address: typeof pv.location?.address === 'string' ? pv.location.address.trim() : '',
            placeId: typeof pv.location?.placeId === 'string' ? pv.location.placeId : '',
            semanticType: normalizeSemanticType(pv.location?.semanticType),
            sourceKind: 'semantic'
          });
        }
      }
    } else if (format === 'legacy_records') {
      // Raw GPS location pings (can have hundreds of thousands of records)
      const items = json.locations;
      const pings = [];
      for (let i = 0; i < items.length; i++) {
        const loc = items[i];
        if (!loc || typeof loc !== 'object') { malformedCount++; continue; }
        // Skip very noisy cell-tower pings (> 1500m accuracy) if accuracy field exists
        if (typeof loc.accuracy === 'number' && loc.accuracy > 1500) continue;
        const pt = parseE7Point(loc);
        const tInfo = parseTimestampInfo(loc.timestamp || loc.timestampMs);
        if (pt && tInfo) {
          pings.push({ ms: tInfo.ms, tzOffsetMin: tInfo.tzOffsetMin, lat: pt[0], lng: pt[1] });
        } else {
          malformedCount++;
        }
      }
      pings.sort((a, b) => a.ms - b.ms);

      // Extract stationary dwells (visits) and movement segments (journeys) from raw GPS pings
      // Stay threshold: stays within 150m for >= 15 min -> inferred raw_gps visit
      // Trip split: time gap > 45 min or distance jump > 150 km or dwell >= 15 min
      let dwellAnchor = null;
      let dwellStartIdx = 0;
      let tripPts = [];
      let tripStart = null;
      let tripEnd = null;

      function flushTrip() {
        if (tripPts.length >= 2 && tripStart && tripEnd) {
          const simplified = simplifyPolyline(tripPts, 0.0014);
          const distKm = computePolylineKm(simplified);
          if (distKm >= 0.15) {
            rawJourneys.push({
              startMs: tripStart.ms,
              endMs: Math.max(tripEnd.ms, tripStart.ms + 60000),
              startTzOffsetMin: tripStart.tzOffsetMin,
              endTzOffsetMin: tripEnd.tzOffsetMin,
              mode: 'unknown',
              modeMeasured: false,
              reportedKm: null,
              pts: simplified,
              sourceKind: 'raw_gps'
            });
          }
        }
        tripPts = [];
        tripStart = null;
        tripEnd = null;
      }

      for (let i = 0; i < pings.length; i++) {
        const p = pings[i];
        if (!dwellAnchor) {
          dwellAnchor = p;
          dwellStartIdx = i;
          tripPts = [[p.lat, p.lng]];
          tripStart = p;
          tripEnd = p;
          continue;
        }

        const prev = pings[i - 1];
        const dtMin = (p.ms - prev.ms) / 60000;
        const stepKm = haversineKm(prev.lat, prev.lng, p.lat, p.lng);
        const fromDwellKm = haversineKm(dwellAnchor.lat, dwellAnchor.lng, p.lat, p.lng);

        if (dtMin > 45 || stepKm > 150) {
          const dwellDurMs = prev.ms - dwellAnchor.ms;
          if (dwellDurMs >= 15 * 60000) {
            visits.push({
              id: `vg_${visits.length}`,
              startMs: dwellAnchor.ms,
              endMs: prev.ms,
              startTzOffsetMin: dwellAnchor.tzOffsetMin,
              durationMs: dwellDurMs,
              lat: dwellAnchor.lat,
              lng: dwellAnchor.lng,
              name: '',
              address: '',
              placeId: '',
              semanticType: 'unknown',
              sourceKind: 'raw_gps'
            });
          }
          flushTrip();
          dwellAnchor = p;
          dwellStartIdx = i;
          tripPts = [[p.lat, p.lng]];
          tripStart = p;
          tripEnd = p;
        } else if (fromDwellKm <= 0.15) {
          // Still stationary at dwell anchor
          if (p.ms - dwellAnchor.ms >= 15 * 60000 && tripPts.length >= 2) {
            // We arrived at a new stationary stop; flush the arriving trip
            flushTrip();
          }
        } else {
          // Moving away from dwell anchor
          const dwellDurMs = prev.ms - dwellAnchor.ms;
          if (dwellDurMs >= 15 * 60000 && i > dwellStartIdx + 1) {
            visits.push({
              id: `vg_${visits.length}`,
              startMs: dwellAnchor.ms,
              endMs: prev.ms,
              startTzOffsetMin: dwellAnchor.tzOffsetMin,
              durationMs: dwellDurMs,
              lat: dwellAnchor.lat,
              lng: dwellAnchor.lng,
              name: '',
              address: '',
              placeId: '',
              semanticType: 'unknown',
              sourceKind: 'raw_gps'
            });
            tripPts = [[dwellAnchor.lat, dwellAnchor.lng], [p.lat, p.lng]];
            tripStart = prev;
            tripEnd = p;
          } else {
            if (!tripStart) {
              tripStart = prev;
              tripPts = [[prev.lat, prev.lng]];
            }
            if (stepKm > 0.05) tripPts.push([p.lat, p.lng]);
            tripEnd = p;
          }
          dwellAnchor = p;
          dwellStartIdx = i;
        }
      }
      if (pings.length > 0 && dwellAnchor) {
        const lastPing = pings[pings.length - 1];
        const finalDwellMs = lastPing.ms - dwellAnchor.ms;
        if (finalDwellMs >= 15 * 60000) {
          visits.push({
            id: `vg_${visits.length}`,
            startMs: dwellAnchor.ms,
            endMs: lastPing.ms,
            startTzOffsetMin: dwellAnchor.tzOffsetMin,
            durationMs: finalDwellMs,
            lat: dwellAnchor.lat,
            lng: dwellAnchor.lng,
            name: '',
            address: '',
            placeId: '',
            semanticType: 'unknown',
            sourceKind: 'raw_gps'
          });
        }
      }
      flushTrip();
      warnings.push('Legacy raw GPS Records.json contains coordinates without semantic place names or transport modes.');
    } else {
      // Modern Android (semanticSegments) or Modern iOS (top-level array)
      const items = format === 'android_modern_segments' ? json.semanticSegments : json;

      if (!Array.isArray(json) && Array.isArray(json.userLocationProfile?.frequentPlaces)) {
        for (const fp of json.userLocationProfile.frequentPlaces) {
          const fPt = parseGeoString(fp?.placeLocation?.latLng || fp?.placeLocation);
          if (!fPt) continue;
          frequentPlaces.push({
            lat: fPt[0],
            lng: fPt[1],
            name: cleanTextName(fp?.name),
            address: typeof fp?.address === 'string' ? fp.address.trim() : '',
            placeId: typeof fp?.placeId === 'string' ? fp.placeId : '',
            semanticType: normalizeSemanticType(fp?.label || fp?.semanticType)
          });
        }
      }

      for (let i = 0; i < items.length; i++) {
        const seg = items[i];
        if (!seg || typeof seg !== 'object') { malformedCount++; continue; }

        const sInfo = parseTimestampInfo(seg.startTime);
        const eInfo = parseTimestampInfo(seg.endTime) || sInfo;

        if (Array.isArray(seg.timelinePath)) {
          for (let j = 0; j < seg.timelinePath.length; j++) {
            const tp = seg.timelinePath[j];
            const pt = parseGeoString(tp?.point);
            if (!pt) continue;
            let ms = NaN;
            if (tp.time) {
              const info = parseTimestampInfo(tp.time);
              ms = info ? info.ms : NaN;
            } else if (sInfo && tp.durationMinutesOffsetFromStartTime != null) {
              ms = sInfo.ms + Number(tp.durationMinutesOffsetFromStartTime) * 60000;
            }
            if (Number.isFinite(ms)) {
              breadcrumbs.push({ ms, lat: pt[0], lng: pt[1] });
            }
          }
        }

        if (seg.activity) {
          const act = seg.activity;
          const startPt = parseGeoString(act.start?.latLng || act.start);
          const endPt = parseGeoString(act.end?.latLng || act.end);
          if (!sInfo || !startPt || !endPt) { malformedCount++; continue; }

          const endMs = eInfo && eInfo.ms >= sInfo.ms ? eInfo.ms : sInfo.ms + 600000;
          const rawMode = act.topCandidate?.type || '';
          const mode = normalizeTransportMode(rawMode);
          const reportedMeters = typeof act.distanceMeters === 'number' && act.distanceMeters > 0
            ? act.distanceMeters
            : null;

          rawJourneys.push({
            startMs: sInfo.ms,
            endMs,
            startTzOffsetMin: sInfo.tzOffsetMin,
            endTzOffsetMin: eInfo ? eInfo.tzOffsetMin : sInfo.tzOffsetMin,
            mode,
            modeMeasured: !!rawMode && mode !== 'unknown',
            reportedKm: reportedMeters ? reportedMeters / 1000 : null,
            pts: [startPt, endPt],
            sourceKind: 'semantic'
          });
        }

        if (seg.visit) {
          const v = seg.visit;
          const tc = v.topCandidate || {};
          const pt = parseGeoString(tc.placeLocation?.latLng || tc.placeLocation);
          if (!sInfo || !pt) { malformedCount++; continue; }

          const endMs = eInfo && eInfo.ms >= sInfo.ms ? eInfo.ms : sInfo.ms;
          visits.push({
            id: `v_${visits.length}`,
            startMs: sInfo.ms,
            endMs,
            startTzOffsetMin: sInfo.tzOffsetMin,
            durationMs: Math.max(0, endMs - sInfo.ms),
            lat: pt[0],
            lng: pt[1],
            name: cleanTextName(tc.placeName || tc.name || tc.placeLocation?.name),
            address: typeof (tc.address || tc.placeLocation?.address) === 'string'
              ? (tc.address || tc.placeLocation?.address).trim()
              : '',
            placeId: typeof tc.placeId === 'string' ? tc.placeId : '',
            semanticType: normalizeSemanticType(tc.semanticType),
            sourceKind: 'semantic'
          });
        }
      }

      // Enrich unnamed visits using userLocationProfile.frequentPlaces (within 250m)
      if (frequentPlaces.length > 0) {
        for (let i = 0; i < visits.length; i++) {
          const v = visits[i];
          for (let j = 0; j < frequentPlaces.length; j++) {
            const fp = frequentPlaces[j];
            if (Math.abs(v.lat - fp.lat) > 0.005 || Math.abs(v.lng - fp.lng) > 0.005) continue;
            if (haversineKm(v.lat, v.lng, fp.lat, fp.lng) <= 0.25) {
              if (v.semanticType === 'unknown' && fp.semanticType !== 'unknown') v.semanticType = fp.semanticType;
              if (!v.name && fp.name) v.name = fp.name;
              if (!v.address && fp.address) v.address = fp.address;
              if (!v.placeId && fp.placeId) v.placeId = fp.placeId;
              break;
            }
          }
        }
      }
    }

    // Sort all collections chronologically
    breadcrumbs.sort((a, b) => a.ms - b.ms);
    rawJourneys.sort((a, b) => a.startMs - b.startMs);
    visits.sort((a, b) => a.startMs - b.startMs);

    // Splice intermediate GPS breadcrumbs into 2-point non-flight journeys
    if (breadcrumbs.length > 0) {
      for (let i = 0; i < rawJourneys.length; i++) {
        const j = rawJourneys[i];
        if (j.mode === 'flying' || j.pts.length > 2) continue;
        const startIdx = lowerBound(breadcrumbs, j.startMs - 120000);
        const spliced = [j.pts[0]];
        for (let k = startIdx; k < breadcrumbs.length; k++) {
          const bc = breadcrumbs[k];
          if (bc.ms > j.endMs + 120000) break;
          spliced.push([bc.lat, bc.lng]);
        }
        spliced.push(j.pts[j.pts.length - 1]);
        if (spliced.length > 2) {
          j.pts = simplifyPolyline(spliced, 0.0012);
        }
      }
    }

    // Deduplicate overlapping / identical journeys & visits
    const dedupedJourneys = [];
    for (let i = 0; i < rawJourneys.length; i++) {
      const cur = rawJourneys[i];
      const prev = dedupedJourneys[dedupedJourneys.length - 1];
      if (prev) {
        const sameStart = Math.abs(cur.startMs - prev.startMs) <= 60000;
        const sameEnd = Math.abs(cur.endMs - prev.endMs) <= 60000;
        const nearStart = haversineKm(cur.pts[0][0], cur.pts[0][1], prev.pts[0][0], prev.pts[0][1]) < 0.25;
        const nearEnd = haversineKm(
          cur.pts[cur.pts.length - 1][0], cur.pts[cur.pts.length - 1][1],
          prev.pts[prev.pts.length - 1][0], prev.pts[prev.pts.length - 1][1]
        ) < 0.25;
        if (sameStart && sameEnd && nearStart && nearEnd) {
          // Keep the richer duplicate (more points or measured mode)
          if (cur.pts.length > prev.pts.length || (cur.modeMeasured && !prev.modeMeasured)) {
            dedupedJourneys[dedupedJourneys.length - 1] = cur;
          }
          continue;
        }
      }
      dedupedJourneys.push(cur);
    }

    const dedupedVisits = [];
    for (let i = 0; i < visits.length; i++) {
      const cur = visits[i];
      const prev = dedupedVisits[dedupedVisits.length - 1];
      if (
        prev &&
        Math.abs(cur.startMs - prev.startMs) <= 60000 &&
        Math.abs(cur.endMs - prev.endMs) <= 60000 &&
        haversineKm(cur.lat, cur.lng, prev.lat, prev.lng) < 0.15
      ) {
        if ((!prev.name && cur.name) || (!prev.address && cur.address)) {
          dedupedVisits[dedupedVisits.length - 1] = cur;
        }
        continue;
      }
      dedupedVisits.push(cur);
    }

    // Finalize journey distances, glitch filtering, and flight inference
    const journeys = [];
    for (let i = 0; i < dedupedJourneys.length; i++) {
      const a = dedupedJourneys[i];
      const startPt = a.pts[0];
      const endPt = a.pts[a.pts.length - 1];
      const straightKm = haversineKm(startPt[0], startPt[1], endPt[0], endPt[1]);
      const polyKm = computePolylineKm(a.pts);
      const durationMs = Math.max(0, a.endMs - a.startMs);
      const durHours = Math.max(0.01, durationMs / 3600000);
      const speedKmh = straightKm / durHours;

      let isGlitch = false;
      if (enableGlitchFilter) {
        if (Math.max(polyKm, a.reportedKm || 0) < 0.15) isGlitch = true;
        if (speedKmh > 1050 && straightKm > 350 && durHours < 0.5) isGlitch = true;
      }
      if (isGlitch) continue;

      const isFlight = a.mode === 'flying' || straightKm >= 300;
      const mode = isFlight ? 'flying' : a.mode;
      // Prefer reported Google distance when sane (within 2.5x of polyline & > straight-line), else polyline
      let distKm = isFlight ? straightKm : polyKm;
      if (!isFlight && a.reportedKm && a.reportedKm >= straightKm * 0.9 && a.reportedKm <= Math.max(polyKm * 2.5, straightKm * 3.5 + 2)) {
        distKm = a.reportedKm;
      }

      const localStart = getLocalParts(a.startMs, a.startTzOffsetMin, startPt[1]);
      if (localStart.year < MIN_VALID_YEAR || localStart.year > MAX_VALID_YEAR) continue;

      journeys.push({
        id: `j_${journeys.length}`,
        startMs: a.startMs,
        endMs: a.endMs,
        durationMs,
        startTzOffsetMin: a.startTzOffsetMin,
        endTzOffsetMin: a.endTzOffsetMin,
        year: localStart.year,
        month: localStart.month,
        day: localStart.day,
        dayOfWeek: localStart.dayOfWeek,
        hour: localStart.hour,
        dateKey: localStart.dateKey,
        tzReliable: localStart.tzReliable,
        mode,
        modeMeasured: a.modeMeasured,
        isFlight,
        inferred: a.sourceKind !== 'semantic',
        sourceKind: a.sourceKind,
        distKm,
        straightKm,
        pts: isFlight ? [startPt, endPt] : a.pts
      });
    }

    // Remove rapid round-trip GPS teleport artifacts (>400km out and back within 2h)
    let cleanedJourneys = journeys;
    if (enableGlitchFilter && journeys.length >= 2) {
      cleanedJourneys = [];
      for (let i = 0; i < journeys.length; i++) {
        const cur = journeys[i];
        const next = journeys[i + 1];
        if (next && cur.distKm > 400 && next.distKm > 400) {
          const gapHours = (next.endMs - cur.startMs) / 3600000;
          const returnDist = haversineKm(
            cur.pts[0][0], cur.pts[0][1],
            next.pts[next.pts.length - 1][0], next.pts[next.pts.length - 1][1]
          );
          if (gapHours < 2.0 && returnDist < 50) {
            i++;
            continue;
          }
        }
        cleanedJourneys.push(cur);
      }
    }

    // Attach local calendar fields to visits
    const normalizedVisits = [];
    for (let i = 0; i < dedupedVisits.length; i++) {
      const v = dedupedVisits[i];
      const localStart = getLocalParts(v.startMs, v.startTzOffsetMin, v.lng);
      if (localStart.year < MIN_VALID_YEAR || localStart.year > MAX_VALID_YEAR) continue;
      normalizedVisits.push({
        ...v,
        id: `v_${normalizedVisits.length}`,
        year: localStart.year,
        month: localStart.month,
        day: localStart.day,
        dayOfWeek: localStart.dayOfWeek,
        hour: localStart.hour,
        dateKey: localStart.dateKey,
        tzReliable: localStart.tzReliable,
        inferred: v.sourceKind !== 'semantic'
      });
    }

    // Detect missing flight bridges (> 250 km gap between consecutive events) — tagged explicitly as bridged/inferred
    const events = [
      ...cleanedJourneys.map(j => ({
        ms: j.startMs,
        endMs: j.endMs,
        tzOffsetMin: j.startTzOffsetMin,
        startPt: j.pts[0],
        endPt: j.pts[j.pts.length - 1]
      })),
      ...normalizedVisits.map(v => ({
        ms: v.startMs,
        endMs: v.endMs,
        tzOffsetMin: v.startTzOffsetMin,
        startPt: [v.lat, v.lng],
        endPt: [v.lat, v.lng]
      }))
    ].sort((a, b) => a.ms - b.ms);

    const bridgedFlights = [];
    for (let i = 1; i < events.length; i++) {
      const prev = events[i - 1];
      const curr = events[i];
      const jumpKm = haversineKm(prev.endPt[0], prev.endPt[1], curr.startPt[0], curr.startPt[1]);
      if (jumpKm > 250 && jumpKm < 18000) {
        const bridgeMs = Math.round((prev.endMs + curr.ms) / 2);
        const alreadyCovered = cleanedJourneys.some(
          j => j.isFlight && Math.abs(j.startMs - bridgeMs) < 12 * 3600000
        );
        if (!alreadyCovered) {
          const estDurMs = Math.round(Math.max(1.0, jumpKm / 780) * 3600000);
          const localStart = getLocalParts(bridgeMs, prev.tzOffsetMin, prev.endPt[1]);
          if (localStart.year >= MIN_VALID_YEAR && localStart.year <= MAX_VALID_YEAR) {
            bridgedFlights.push({
              id: `bridge_${bridgedFlights.length}`,
              startMs: bridgeMs,
              endMs: bridgeMs + estDurMs,
              durationMs: estDurMs,
              startTzOffsetMin: prev.tzOffsetMin,
              endTzOffsetMin: curr.tzOffsetMin,
              year: localStart.year,
              month: localStart.month,
              day: localStart.day,
              dayOfWeek: localStart.dayOfWeek,
              hour: localStart.hour,
              dateKey: localStart.dateKey,
              tzReliable: localStart.tzReliable,
              mode: 'flying',
              modeMeasured: false,
              isFlight: true,
              inferred: true,
              sourceKind: 'bridged',
              distKm: jumpKm,
              straightKm: jumpKm,
              pts: [prev.endPt, curr.startPt]
            });
          }
        }
      }
    }

    const allJourneys = cleanedJourneys.concat(bridgedFlights).sort((a, b) => a.startMs - b.startMs);

    // Collect available years & coverage metadata
    const yearsSet = new Set();
    let minMs = Infinity;
    let maxMs = -Infinity;
    for (const j of allJourneys) {
      yearsSet.add(j.year);
      if (j.startMs < minMs) minMs = j.startMs;
      if (j.endMs > maxMs) maxMs = j.endMs;
    }
    for (const v of normalizedVisits) {
      yearsSet.add(v.year);
      if (v.startMs < minMs) minMs = v.startMs;
      if (v.endMs > maxMs) maxMs = v.endMs;
    }
    const availableYears = Array.from(yearsSet).sort((a, b) => a - b);

    return {
      meta: {
        format,
        isRawGpsOnly: format === 'legacy_records',
        availableYears,
        dateRange: Number.isFinite(minMs) ? { startMs: minMs, endMs: maxMs } : null,
        totalRawJourneys: allJourneys.length,
        totalRawVisits: normalizedVisits.length,
        malformedCount,
        warnings
      },
      journeys: allJourneys,
      visits: normalizedVisits,
      frequentPlaces
    };
  }

  return {
    detectFormat,
    parseTimestampInfo,
    getLocalParts,
    normalizeTransportMode,
    normalizeTimeline
  };
});
