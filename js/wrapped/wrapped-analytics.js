/**
 * Travel Wrapped — Pure Analytics & Travel Personality Engine
 * UI-Independent • Deterministic • Measured vs Inferred Provenance
 * 100% Client-Side • UMD (Browser / Worker / Node)
 */
(function (root, factory) {
  const geo =
    typeof module === 'object' && module.exports
      ? require('./geo-gazetteer.js')
      : root.TravelWrappedGeo;
  const norm =
    typeof module === 'object' && module.exports
      ? require('./timeline-normalizer.js')
      : root.TravelWrappedNormalizer;
  const api = factory(geo, norm);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TravelWrappedAnalytics = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (Geo, Normalizer) {
  'use strict';

  const { haversineKm, matchCityCountry, parseAddressHints, EARTH_CIRCUMFERENCE_KM, clamp } = Geo;
  const { getLocalParts } = Normalizer;

  const MONTHS_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const WEEKDAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const MODE_LABELS = {
    driving: 'Driving',
    walking: 'Walking',
    running: 'Running',
    cycling: 'Cycling',
    motorcycle: 'Two-Wheeler',
    train: 'Train / Metro',
    bus: 'Bus',
    transit: 'Public Transit',
    flying: 'Flying',
    ferry: 'Ferry',
    unknown: 'Unknown'
  };

  const TIME_BUCKETS = [
    { id: 'early_morning', label: 'Early Morning', range: '5 AM – 8 AM', match: h => h >= 5 && h < 8 },
    { id: 'morning', label: 'Morning', range: '8 AM – 12 PM', match: h => h >= 8 && h < 12 },
    { id: 'afternoon', label: 'Afternoon', range: '12 PM – 5 PM', match: h => h >= 12 && h < 17 },
    { id: 'evening', label: 'Evening', range: '5 PM – 9 PM', match: h => h >= 17 && h < 21 },
    { id: 'night', label: 'Late Night', range: '9 PM – 5 AM', match: h => h >= 21 || h < 5 }
  ];

  function metric(value, provenance = 'measured', reason = null) {
    const available = value !== null && value !== undefined && !(typeof value === 'number' && !Number.isFinite(value));
    return { value: available ? value : null, available, provenance, reason: available ? null : (reason || 'Insufficient data') };
  }

  function unavailable(reason) {
    return { value: null, available: false, provenance: 'unavailable', reason: reason || 'Insufficient data' };
  }

  function median(nums) {
    if (!nums || !nums.length) return null;
    const sorted = nums.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function formatMinutesOfDay(mins) {
    if (!Number.isFinite(mins)) return null;
    const wrapped = ((Math.round(mins) % 1440) + 1440) % 1440;
    const h24 = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    const period = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  }

  function formatDateShort(dateKey) {
    if (!dateKey) return '';
    const [y, m, d] = dateKey.split('-').map(Number);
    if (!y || !m || !d) return dateKey;
    return `${MONTHS_SHORT[m - 1]} ${d}`;
  }

  /**
   * Grid-accelerated spatial clustering for visits (~150 m radius, or matching placeId).
   * Prevents individual GPS pings from inflating unique place counts.
   */
  function clusterVisits(visits) {
    if (!visits || !visits.length) return [];

    const CELL_DEG = 0.002; // ~220m cell size
    const grid = new Map();
    const placeIdMap = new Map();
    const clusters = [];

    function cellKey(lat, lng) {
      return `${Math.floor(lat / CELL_DEG)}_${Math.floor(lng / CELL_DEG)}`;
    }

    function addToGrid(cluster) {
      const key = cellKey(cluster.lat, cluster.lng);
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(cluster);
    }

    for (let i = 0; i < visits.length; i++) {
      const v = visits[i];
      let matched = null;

      if (v.placeId && placeIdMap.has(v.placeId)) {
        matched = placeIdMap.get(v.placeId);
      } else {
        const cx = Math.floor(v.lat / CELL_DEG);
        const cy = Math.floor(v.lng / CELL_DEG);
        let bestDist = Infinity;
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = grid.get(`${cx + dx}_${cy + dy}`);
            if (!bucket) continue;
            for (let b = 0; b < bucket.length; b++) {
              const cand = bucket[b];
              const d = haversineKm(cand.lat, cand.lng, v.lat, v.lng);
              const maxRadius = (v.name && cand.name && v.name.toLowerCase() === cand.name.toLowerCase()) ? 0.35 : 0.15;
              if (d <= maxRadius && d < bestDist) {
                bestDist = d;
                matched = cand;
              }
            }
          }
        }
      }

      const isWeekend = v.dayOfWeek === 0 || v.dayOfWeek === 6;
      const isOvernight = v.hour >= 22 || v.hour <= 5 || v.durationMs >= 6 * 3600000;

      if (matched) {
        // Weighted running centroid
        const n = matched.visitCount;
        matched.lat = (matched.lat * n + v.lat) / (n + 1);
        matched.lng = (matched.lng * n + v.lng) / (n + 1);
        matched.visitCount++;
        matched.totalDurationMs += v.durationMs;
        if (isWeekend) matched.weekendVisits++;
        else matched.weekdayVisits++;
        if (isOvernight) matched.overnightVisits++;
        matched.monthCounts[v.month]++;
        matched.dateKeys.add(v.dateKey);
        if (v.startMs < matched.firstVisitMs) matched.firstVisitMs = v.startMs;
        if (v.endMs > matched.lastVisitMs) matched.lastVisitMs = v.endMs;
        if (!matched.name && v.name) matched.name = v.name;
        if (!matched.address && v.address) matched.address = v.address;
        if (!matched.placeId && v.placeId) {
          matched.placeId = v.placeId;
          placeIdMap.set(v.placeId, matched);
        }
        if (v.semanticType === 'home') matched.semanticType = 'home';
        else if (v.semanticType === 'inferred_home' && matched.semanticType !== 'home') matched.semanticType = 'inferred_home';
        else if (v.semanticType === 'work' && matched.semanticType === 'unknown') matched.semanticType = 'work';
        else if (v.semanticType === 'inferred_work' && matched.semanticType === 'unknown') matched.semanticType = 'inferred_work';
        if (v.sourceKind === 'semantic') matched.hasSemanticVisit = true;
      } else {
        const monthCounts = new Array(12).fill(0);
        monthCounts[v.month] = 1;
        const cluster = {
          id: `pl_${clusters.length}`,
          lat: v.lat,
          lng: v.lng,
          name: v.name || '',
          address: v.address || '',
          placeId: v.placeId || '',
          semanticType: v.semanticType || 'unknown',
          visitCount: 1,
          totalDurationMs: v.durationMs,
          weekdayVisits: isWeekend ? 0 : 1,
          weekendVisits: isWeekend ? 1 : 0,
          overnightVisits: isOvernight ? 1 : 0,
          monthCounts,
          dateKeys: new Set([v.dateKey]),
          firstVisitMs: v.startMs,
          lastVisitMs: v.endMs,
          hasSemanticVisit: v.sourceKind === 'semantic',
          isHome: false,
          homeProvenance: null
        };
        clusters.push(cluster);
        addToGrid(cluster);
        if (cluster.placeId) placeIdMap.set(cluster.placeId, cluster);
      }
    }

    // Enrich each cluster with offline gazetteer city/country + optional address hints
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i];
      const geoMatch = matchCityCountry(c.lat, c.lng);
      const addrHints = parseAddressHints(c.address);
      c.city = geoMatch ? geoMatch.city : (addrHints && addrHints.city ? addrHints.city : null);
      c.region = geoMatch ? geoMatch.region : null;
      c.country = geoMatch ? geoMatch.country : (addrHints && addrHints.country ? addrHints.country : null);
      c.neighbourhood = addrHints && addrHints.neighbourhood ? addrHints.neighbourhood : null;
      c.activeDays = c.dateKeys.size;
      c.maxMonthlyVisits = Math.max(...c.monthCounts);
      c.maxMonthlyIndex = c.monthCounts.indexOf(c.maxMonthlyVisits);

      if (c.name) {
        c.displayName = c.name;
        c.labelProvenance = 'measured';
      } else if (c.semanticType === 'home' || c.semanticType === 'inferred_home') {
        c.displayName = 'Home';
        c.labelProvenance = c.semanticType === 'home' ? 'measured' : 'inferred';
      } else if (c.semanticType === 'work' || c.semanticType === 'inferred_work') {
        c.displayName = 'Work';
        c.labelProvenance = c.semanticType === 'work' ? 'measured' : 'inferred';
      } else if (c.neighbourhood && c.city) {
        c.displayName = `${c.neighbourhood}, ${c.city}`;
        c.labelProvenance = 'measured';
      } else if (c.city) {
        c.displayName = `${c.city} Spot`;
        c.labelProvenance = 'inferred';
      } else {
        c.displayName = `Spot (${c.lat.toFixed(2)}°, ${c.lng.toFixed(2)}°)`;
        c.labelProvenance = 'inferred';
      }
    }

    return clusters;
  }

  /**
   * Identify primary Home cluster using explicit semantic tags first, then conservative overnight inference.
   */
  function detectHomeCluster(clusters) {
    if (!clusters.length) return null;

    // 1. Explicit semantic home tag from JSON
    const explicit = clusters
      .filter(c => c.semanticType === 'home' || c.semanticType === 'inferred_home')
      .sort((a, b) => b.visitCount - a.visitCount);
    if (explicit.length) {
      const home = explicit[0];
      home.isHome = true;
      home.homeProvenance = home.semanticType === 'home' ? 'measured' : 'inferred';
      if (!home.name) home.displayName = 'Home';
      return home;
    }

    // 2. Conservative overnight heuristic (requires >= 10 total overnight visits & >= 30% dominance)
    const totalOvernight = clusters.reduce((acc, c) => acc + c.overnightVisits, 0);
    if (totalOvernight >= 10) {
      const byOvernight = clusters.slice().sort((a, b) => b.overnightVisits - a.overnightVisits || b.totalDurationMs - a.totalDurationMs);
      const top = byOvernight[0];
      if (top.overnightVisits >= 5 && top.overnightVisits / totalOvernight >= 0.30) {
        top.isHome = true;
        top.homeProvenance = 'inferred';
        return top;
      }
    }

    return null;
  }

  /**
   * Compute longest continuous stay away from home (> 25 km away, >= 1 full calendar day).
   */
  function computeLongestAwayStay(home, journeys, visits) {
    if (!home) return unavailable('Home location could not be reliably identified');

    const awayThresholdKm = 25;
    const events = [];
    for (const v of visits) {
      const d = haversineKm(home.lat, home.lng, v.lat, v.lng);
      events.push({ startMs: v.startMs, endMs: v.endMs, dateKey: v.dateKey, away: d > awayThresholdKm, lat: v.lat, lng: v.lng, label: v.name });
    }
    for (const j of journeys) {
      const endPt = j.pts[j.pts.length - 1];
      const d = haversineKm(home.lat, home.lng, endPt[0], endPt[1]);
      events.push({ startMs: j.startMs, endMs: j.endMs, dateKey: j.dateKey, away: d > awayThresholdKm, lat: endPt[0], lng: endPt[1], label: '' });
    }
    if (events.length < 2) return unavailable('Not enough travel events to measure away-from-home stays');

    events.sort((a, b) => a.startMs - b.startMs);

    let bestStreak = null;
    let curStart = null;
    let curEnd = null;
    let curCities = new Set();
    let curDays = new Set();

    function closeStreak() {
      if (curStart !== null && curEnd !== null) {
        const spanDays = Math.max(curDays.size, Math.round((curEnd - curStart) / 86400000));
        if (spanDays >= 2 && (!bestStreak || spanDays > bestStreak.days)) {
          bestStreak = {
            days: spanDays,
            startMs: curStart,
            endMs: curEnd,
            startDateKey: getLocalParts(curStart, null, home.lng).dateKey,
            endDateKey: getLocalParts(curEnd, null, home.lng).dateKey,
            destinations: Array.from(curCities).slice(0, 4)
          };
        }
      }
      curStart = null;
      curEnd = null;
      curCities = new Set();
      curDays = new Set();
    }

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.away) {
        // Break streak if there is a recording gap > 14 days (avoid counting missing data as a trip)
        if (curEnd !== null && ev.startMs - curEnd > 14 * 86400000) {
          closeStreak();
        }
        if (curStart === null) curStart = ev.startMs;
        curEnd = Math.max(curEnd || ev.endMs, ev.endMs);
        curDays.add(ev.dateKey);
        const geo = matchCityCountry(ev.lat, ev.lng);
        if (geo) curCities.add(geo.city);
      } else {
        closeStreak();
      }
    }
    closeStreak();

    if (!bestStreak) return unavailable('No multi-day stay away from home recorded');
    return metric(bestStreak, home.homeProvenance === 'measured' ? 'measured' : 'inferred');
  }

  /**
   * Compute routine leave-home & return-home windows and commuting stats (strictly non-sensitive).
   */
  function computeLifestyleAndRoutine(home, journeys, visits, clusters, weekdayProfile) {
    // Group journeys by dateKey
    const byDay = new Map();
    for (const j of journeys) {
      if (!byDay.has(j.dateKey)) byDay.set(j.dateKey, []);
      byDay.get(j.dateKey).push(j);
    }

    const leaveMinutes = [];
    const returnMinutes = [];

    if (home) {
      for (const [, dayJourneys] of byDay) {
        if (!dayJourneys.length) continue;
        // First departure from within 400m of home between 4 AM and 3 PM
        for (let i = 0; i < dayJourneys.length; i++) {
          const j = dayJourneys[i];
          if (!j.tzReliable && j.sourceKind === 'bridged') continue;
          const dStart = haversineKm(home.lat, home.lng, j.pts[0][0], j.pts[0][1]);
          const dEnd = haversineKm(home.lat, home.lng, j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1]);
          if (dStart <= 0.45 && dEnd > 0.45) {
            const p = getLocalParts(j.startMs, j.startTzOffsetMin, j.pts[0][1]);
            const mins = p.hour * 60 + p.minute;
            if (mins >= 4 * 60 && mins <= 15 * 60) {
              leaveMinutes.push(mins);
              break;
            }
          }
        }
        // Last return to within 400m of home between 2 PM and 2 AM
        for (let i = dayJourneys.length - 1; i >= 0; i--) {
          const j = dayJourneys[i];
          if (!j.tzReliable && j.sourceKind === 'bridged') continue;
          const dStart = haversineKm(home.lat, home.lng, j.pts[0][0], j.pts[0][1]);
          const dEnd = haversineKm(home.lat, home.lng, j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1]);
          if (dEnd <= 0.45 && dStart > 0.45) {
            const p = getLocalParts(j.endMs, j.endTzOffsetMin, j.pts[j.pts.length - 1][1]);
            let mins = p.hour * 60 + p.minute;
            if (mins < 4 * 60) mins += 1440; // Treat 0:00–3:59 AM as late evening return
            if (mins >= 14 * 60 && mins <= 26 * 60) {
              returnMinutes.push(mins);
              break;
            }
          }
        }
      }
    }

    const typicalLeaveHome = leaveMinutes.length >= 5
      ? metric({ minutesOfDay: Math.round(median(leaveMinutes)), formatted: formatMinutesOfDay(median(leaveMinutes)), sampleDays: leaveMinutes.length }, home.homeProvenance === 'measured' ? 'measured' : 'inferred')
      : unavailable('Need at least 5 recorded departures from home');

    const typicalReturnHome = returnMinutes.length >= 5
      ? metric({ minutesOfDay: Math.round(median(returnMinutes)) % 1440, formatted: formatMinutesOfDay(median(returnMinutes)), sampleDays: returnMinutes.length }, home.homeProvenance === 'measured' ? 'measured' : 'inferred')
      : unavailable('Need at least 5 recorded returns to home');

    // Weekday (Mon..Fri) vs Weekend (Sat, Sun) most active days
    const weekdaysOnly = weekdayProfile.filter(d => d.dayIndex >= 1 && d.dayIndex <= 5);
    const weekendsOnly = weekdayProfile.filter(d => d.dayIndex === 0 || d.dayIndex === 6);
    const bestWeekday = weekdaysOnly.slice().sort((a, b) => b.journeys - a.journeys || b.distanceKm - a.distanceKm)[0];
    const bestWeekend = weekendsOnly.slice().sort((a, b) => b.journeys - a.journeys || b.distanceKm - a.distanceKm)[0];

    const mostActiveWeekday = bestWeekday && bestWeekday.journeys > 0
      ? metric({ dayIndex: bestWeekday.dayIndex, name: bestWeekday.name, journeys: bestWeekday.journeys, distanceKm: bestWeekday.distanceKm }, 'measured')
      : unavailable('No weekday journeys recorded');

    const mostActiveWeekendDay = bestWeekend && bestWeekend.journeys > 0
      ? metric({ dayIndex: bestWeekend.dayIndex, name: bestWeekend.name, journeys: bestWeekend.journeys, distanceKm: bestWeekend.distanceKm }, 'measured')
      : unavailable('No weekend journeys recorded');

    // Average commuting duration: recurring Mon-Fri trips between Home and top weekday destination
    let avgCommuteDuration = unavailable('Not enough recurring weekday trips to measure commute');
    const nonHomeClusters = clusters.filter(c => !c.isHome);
    const topWeekdayDest = nonHomeClusters
      .slice()
      .sort((a, b) => b.weekdayVisits - a.weekdayVisits)[0];

    if (home && topWeekdayDest && topWeekdayDest.weekdayVisits >= 4) {
      const commuteDurs = [];
      for (const j of journeys) {
        if (j.isFlight || j.durationMs <= 0 || j.durationMs > 3 * 3600000) continue;
        if (j.dayOfWeek === 0 || j.dayOfWeek === 6) continue;
        const sHome = haversineKm(home.lat, home.lng, j.pts[0][0], j.pts[0][1]) <= 0.5;
        const eHome = haversineKm(home.lat, home.lng, j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1]) <= 0.5;
        const sDest = haversineKm(topWeekdayDest.lat, topWeekdayDest.lng, j.pts[0][0], j.pts[0][1]) <= 0.5;
        const eDest = haversineKm(topWeekdayDest.lat, topWeekdayDest.lng, j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1]) <= 0.5;
        if ((sHome && eDest) || (sDest && eHome)) {
          commuteDurs.push(j.durationMs);
        }
      }
      if (commuteDurs.length >= 4) {
        const avgMs = commuteDurs.reduce((a, b) => a + b, 0) / commuteDurs.length;
        const prov = (topWeekdayDest.semanticType === 'work' && home.homeProvenance === 'measured') ? 'measured' : 'inferred';
        avgCommuteDuration = metric({
          durationMs: Math.round(avgMs),
          minutes: Math.round(avgMs / 60000),
          sampleTrips: commuteDurs.length,
          destinationLabel: topWeekdayDest.displayName
        }, prov);
      }
    }

    // Routine shift over the year: compare first half (months 0..5) vs second half (months 6..11)
    const h1Journeys = journeys.filter(j => j.month < 6);
    const h2Journeys = journeys.filter(j => j.month >= 6);
    const h1Months = new Set(h1Journeys.map(j => j.month)).size;
    const h2Months = new Set(h2Journeys.map(j => j.month)).size;

    let routineShift = unavailable('Requires travel activity across both halves of the year');
    if (h1Months >= 2 && h2Months >= 2 && h1Journeys.length >= 5 && h2Journeys.length >= 5) {
      const h1KmPerMonth = h1Journeys.reduce((a, j) => a + j.distKm, 0) / h1Months;
      const h2KmPerMonth = h2Journeys.reduce((a, j) => a + j.distKm, 0) / h2Months;
      const h1TripsPerMonth = h1Journeys.length / h1Months;
      const h2TripsPerMonth = h2Journeys.length / h2Months;
      const kmChangePct = h1KmPerMonth > 1 ? Math.round(((h2KmPerMonth - h1KmPerMonth) / h1KmPerMonth) * 100) : 0;
      const tripsChangePct = h1TripsPerMonth > 0.5 ? Math.round(((h2TripsPerMonth - h1TripsPerMonth) / h1TripsPerMonth) * 100) : 0;

      // Also check if primary city shifted between H1 and H2
      const h1Cities = new Map();
      const h2Cities = new Map();
      for (const v of visits) {
        const g = matchCityCountry(v.lat, v.lng);
        if (!g) continue;
        const map = v.month < 6 ? h1Cities : h2Cities;
        map.set(g.city, (map.get(g.city) || 0) + 1);
      }
      const topH1City = Array.from(h1Cities.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const topH2City = Array.from(h2Cities.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      const cityChanged = !!(topH1City && topH2City && topH1City !== topH2City);

      routineShift = metric({
        h1KmPerMonth: Math.round(h1KmPerMonth),
        h2KmPerMonth: Math.round(h2KmPerMonth),
        kmChangePct,
        tripsChangePct,
        topH1City,
        topH2City,
        cityChanged,
        significant: Math.abs(kmChangePct) >= 35 || Math.abs(tripsChangePct) >= 30 || cityChanged
      }, 'measured');
    }

    return {
      typicalLeaveHome,
      typicalReturnHome,
      mostActiveWeekday,
      mostActiveWeekendDay,
      avgCommuteDuration,
      routineShift
    };
  }

  /**
   * Deterministic Travel Personality Engine (8 transparent archetypes).
   */
  function classifyPersonality(ctx) {
    const {
      totalDistanceKm,
      totalJourneys,
      flightsCount,
      flightDistanceShare,
      uniqueCitiesCount,
      uniqueCountriesCount,
      uniquePlacesCount,
      activeDays,
      weekendDistanceShare,
      weekendJourneyShare,
      nightJourneyShare,
      nightReliable,
      activeModesShare, // walking + cycling + transit + train + bus
      groundLongTrips,  // non-flight >= 50 km
      top3RepeatShare,
      homeVisitShare,
      nonHomePlaceCount,
      eveningWeekendVenues
    } = ctx;

    const avgDistPerJourney = totalJourneys > 0 ? totalDistanceKm / totalJourneys : 0;
    const explorationRatio = totalJourneys > 0 ? uniquePlacesCount / Math.max(1, totalJourneys) : 0;

    const candidates = [
      {
        id: 'frequent_flyer',
        title: 'The Frequent Flyer',
        tagline: 'Window seat enthusiast with a permanent boarding pass.',
        description: 'You racked up serious altitude this year, connecting distant cities and turning airport terminals into a second living room.',
        gradient: ['#0ea5e9', '#6366f1', '#1e1b4b'],
        score: clamp(
          (flightsCount >= 2 ? 25 : 0) +
          Math.min(40, flightsCount * 8) +
          flightDistanceShare * 35 +
          Math.min(15, Math.max(0, uniqueCitiesCount - 2) * 3) +
          Math.min(15, Math.max(0, uniqueCountriesCount - 1) * 7),
          0, 100
        ),
        supportingStats: [
          { label: 'Flights logged', value: `${flightsCount}` },
          { label: 'Distance by air', value: `${Math.round(flightDistanceShare * 100)}%` },
          { label: 'Cities reached', value: uniqueCitiesCount > 0 ? `${uniqueCitiesCount}` : 'Multi-region' }
        ]
      },
      {
        id: 'weekend_wanderer',
        title: 'Weekend Wanderer',
        tagline: 'Monday to Friday is just the countdown to Saturday.',
        description: 'Your map lights up the moment the weekend hits — you cover a disproportionate share of your kilometres on Saturdays and Sundays.',
        gradient: ['#f97316', '#ec4899', '#3b0764'],
        score: clamp(
          (weekendDistanceShare > 0.36 ? (weekendDistanceShare - 0.28) * 165 : weekendDistanceShare * 60) +
          (weekendJourneyShare > 0.34 ? (weekendJourneyShare - 0.28) * 90 : 0) +
          (totalDistanceKm > 250 ? 12 : 0),
          0, 100
        ),
        supportingStats: [
          { label: 'Weekend distance', value: `${Math.round(weekendDistanceShare * 100)}%` },
          { label: 'Weekend journeys', value: `${Math.round(weekendJourneyShare * 100)}%` },
          { label: 'Active travel days', value: `${activeDays}` }
        ]
      },
      {
        id: 'road_warrior',
        title: 'The Road Warrior',
        tagline: 'Highways, road trips, and kilometres that never quit.',
        description: 'Planes are optional when the open road is calling. You logged major ground distance and long inter-city drives throughout the year.',
        gradient: ['#eab308', '#ea580c', '#431407'],
        score: clamp(
          Math.min(35, ((totalDistanceKm * (1 - flightDistanceShare)) / 4000) * 35) +
          Math.min(35, groundLongTrips * 6) +
          Math.min(20, (avgDistPerJourney / 25) * 14) +
          (flightDistanceShare < 0.45 ? 10 : 0),
          0, 100
        ),
        supportingStats: [
          { label: 'Ground distance', value: `${Math.round(totalDistanceKm * (1 - flightDistanceShare)).toLocaleString()} km` },
          { label: '50km+ ground legs', value: `${groundLongTrips}` },
          { label: 'Avg trip length', value: `${avgDistPerJourney.toFixed(1)} km` }
        ]
      },
      {
        id: 'night_owl',
        title: 'The Night Owl',
        tagline: 'Your favourite routes start after the streetlights turn on.',
        description: 'While everyone else was winding down, your timeline stayed awake — a standout slice of your journeys kicked off after 9 PM.',
        gradient: ['#6366f1', '#a855f7', '#0f172a'],
        score: nightReliable
          ? clamp(
              (nightJourneyShare > 0.22 ? 30 + (nightJourneyShare - 0.22) * 180 : nightJourneyShare * 110) +
              (totalJourneys >= 15 ? 10 : 0),
              0, 100
            )
          : 0,
        supportingStats: [
          { label: 'Late-night trips', value: `${Math.round(nightJourneyShare * 100)}%` },
          { label: 'Total journeys', value: `${totalJourneys.toLocaleString()}` },
          { label: 'Unique spots', value: `${uniquePlacesCount}` }
        ]
      },
      {
        id: 'urban_explorer',
        title: 'The Urban Explorer',
        tagline: 'Always finding a new street, café, or corner of the city.',
        description: 'You thrive on variety — discovering dozens of distinct spots and mixing local transit, walks, and city hops with curiosity.',
        gradient: ['#14b8a6', '#06b6d4', '#0f172a'],
        score: clamp(
          Math.min(35, (uniquePlacesCount / 40) * 35) +
          Math.min(28, explorationRatio * 55) +
          activeModesShare * 30 +
          (uniquePlacesCount >= 12 ? 10 : 0),
          0, 100
        ),
        supportingStats: [
          { label: 'Places visited', value: `${uniquePlacesCount}` },
          { label: 'Walk / transit share', value: `${Math.round(activeModesShare * 100)}%` },
          { label: 'Exploration score', value: `${Math.round(clamp(explorationRatio * 100, 0, 100))}%` }
        ]
      },
      {
        id: 'social_butterfly',
        title: 'The Social Butterfly',
        tagline: 'Every neighbourhood spot knows your arrival time.',
        description: 'You stayed wonderfully out and about — bouncing across a wide circle of local destinations, especially during evenings and weekends.',
        gradient: ['#f43f5e', '#fb923c', '#4c0519'],
        score: clamp(
          Math.min(35, (nonHomePlaceCount / 30) * 35) +
          Math.min(35, (eveningWeekendVenues / 15) * 35) +
          (1 - homeVisitShare) * 25,
          0, 100
        ),
        supportingStats: [
          { label: 'Non-home spots', value: `${nonHomePlaceCount}` },
          { label: 'Weekend / eve spots', value: `${eveningWeekendVenues}` },
          { label: 'Active days', value: `${activeDays}` }
        ]
      },
      {
        id: 'routine_master',
        title: 'The Routine Master',
        tagline: 'Precision timing. Trusted favourites. Zero wasted detours.',
        description: 'You know what works and you stick to it — your favourite anchor locations and steady weekday rhythm powered most of your year.',
        gradient: ['#22c55e', '#0ea5e9', '#052e16'],
        score: clamp(
          top3RepeatShare * 60 +
          (1 - weekendJourneyShare) * 28 +
          (totalJourneys >= 20 ? 12 : 0),
          0, 100
        ),
        supportingStats: [
          { label: 'Top 3 spots share', value: `${Math.round(top3RepeatShare * 100)}%` },
          { label: 'Weekday rhythm', value: `${Math.round((1 - weekendJourneyShare) * 100)}%` },
          { label: 'Journeys logged', value: `${totalJourneys.toLocaleString()}` }
        ]
      },
      {
        id: 'homebody',
        title: 'The Homebody',
        tagline: 'Peak comfort, short hops, and home always close by.',
        description: 'Why chase airport queues when your favourite zone is right around the corner? You kept your footprint cosy and close to base.',
        gradient: ['#8b5cf6', '#ec4899', '#1e1b4b'],
        score: clamp(
          (totalDistanceKm < 1500 ? (1 - totalDistanceKm / 1500) * 42 : 0) +
          homeVisitShare * 38 +
          (flightsCount === 0 ? 14 : 0) +
          (uniquePlacesCount < 15 ? 10 : 0),
          0, 100
        ),
        supportingStats: [
          { label: 'Total distance', value: `${Math.round(totalDistanceKm).toLocaleString()} km` },
          { label: 'Flights', value: `${flightsCount}` },
          { label: 'Active days', value: `${activeDays}` }
        ]
      }
    ];

    candidates.sort((a, b) => b.score - a.score);
    const winner = candidates[0];
    return {
      id: winner.id,
      title: winner.title,
      tagline: winner.tagline,
      description: winner.description,
      gradient: winner.gradient,
      score: Math.round(winner.score),
      lowConfidence: totalJourneys < 8,
      supportingStats: winner.supportingStats,
      breakdown: candidates.map(c => ({ id: c.id, title: c.title, score: Math.round(c.score) }))
    };
  }

  /**
   * Build the 12-month breakdown for the selected year.
   */
  function buildMonthlyRecap(journeys, visits, clusters) {
    const months = MONTHS_FULL.map((name, idx) => ({
      monthIndex: idx,
      name,
      shortName: MONTHS_SHORT[idx],
      distanceKm: 0,
      journeysCount: 0,
      flightsCount: 0,
      placesCount: 0,
      activeDaysSet: new Set(),
      dayMap: new Map(),
      longestJourney: null,
      placeIds: new Set()
    }));

    for (const j of journeys) {
      const m = months[j.month];
      if (!m) continue;
      m.distanceKm += j.distKm;
      m.journeysCount++;
      if (j.isFlight) m.flightsCount++;
      m.activeDaysSet.add(j.dateKey);

      const dEntry = m.dayMap.get(j.dateKey) || { dateKey: j.dateKey, distanceKm: 0, journeysCount: 0 };
      dEntry.distanceKm += j.distKm;
      dEntry.journeysCount++;
      m.dayMap.set(j.dateKey, dEntry);

      if (!m.longestJourney || j.distKm > m.longestJourney.distKm) {
        const sGeo = matchCityCountry(j.pts[0][0], j.pts[0][1]);
        const eGeo = matchCityCountry(j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1]);
        m.longestJourney = {
          distKm: Math.round(j.distKm * 10) / 10,
          mode: j.mode,
          modeLabel: MODE_LABELS[j.mode] || 'Travel',
          dateKey: j.dateKey,
          dateLabel: formatDateShort(j.dateKey),
          fromCity: sGeo ? sGeo.city : null,
          toCity: eGeo ? eGeo.city : null,
          isFlight: j.isFlight
        };
      }
    }

    for (const v of visits) {
      const m = months[v.month];
      if (!m) continue;
      m.activeDaysSet.add(v.dateKey);
    }

    for (const c of clusters) {
      for (let mIdx = 0; mIdx < 12; mIdx++) {
        if (c.monthCounts[mIdx] > 0) months[mIdx].placeIds.add(c.id);
      }
    }

    const avgMonthKm = months.reduce((acc, m) => acc + m.distanceKm, 0) / Math.max(1, months.filter(m => m.journeysCount > 0).length);

    return months.map(m => {
      const busiestDay = Array.from(m.dayMap.values())
        .sort((a, b) => b.distanceKm - a.distanceKm || b.journeysCount - a.journeysCount)[0] || null;

      // Pick top non-home place for this month
      let topPlace = null;
      let topPlaceCount = 0;
      for (const c of clusters) {
        if (c.isHome) continue;
        if (c.monthCounts[m.monthIndex] > topPlaceCount) {
          topPlaceCount = c.monthCounts[m.monthIndex];
          topPlace = c;
        }
      }

      // Generate supported monthly observation (never fabricated)
      let observation = null;
      if (m.journeysCount === 0 && m.activeDaysSet.size === 0) {
        observation = null;
      } else if (m.flightsCount >= 2) {
        observation = `Took ${m.flightsCount} flights covering ${Math.round(m.distanceKm).toLocaleString()} km.`;
      } else if (topPlace && topPlaceCount >= 8 && topPlace.labelProvenance === 'measured') {
        observation = `Visited ${topPlace.displayName} ${topPlaceCount} times this month.`;
      } else if (m.longestJourney && m.longestJourney.distKm >= 150) {
        const route = m.longestJourney.fromCity && m.longestJourney.toCity && m.longestJourney.fromCity !== m.longestJourney.toCity
          ? ` (${m.longestJourney.fromCity} → ${m.longestJourney.toCity})`
          : '';
        observation = `Biggest leg: ${Math.round(m.longestJourney.distKm).toLocaleString()} km${route} on ${m.longestJourney.dateLabel}.`;
      } else if (avgMonthKm > 10 && m.distanceKm >= avgMonthKm * 1.5) {
        observation = `High-mileage month — ${Math.round((m.distanceKm / avgMonthKm) * 100 - 100)}% above your monthly average.`;
      } else if (busiestDay) {
        observation = `Peak day was ${formatDateShort(busiestDay.dateKey)} with ${Math.round(busiestDay.distanceKm).toLocaleString()} km across ${busiestDay.journeysCount} ${busiestDay.journeysCount === 1 ? 'trip' : 'trips'}.`;
      }

      return {
        monthIndex: m.monthIndex,
        name: m.name,
        shortName: m.shortName,
        hasData: m.journeysCount > 0 || m.activeDaysSet.size > 0,
        distanceKm: Math.round(m.distanceKm * 10) / 10,
        journeysCount: m.journeysCount,
        flightsCount: m.flightsCount,
        placesCount: m.placeIds.size,
        activeDays: m.activeDaysSet.size,
        busiestDay: busiestDay
          ? {
              dateKey: busiestDay.dateKey,
              label: formatDateShort(busiestDay.dateKey),
              distanceKm: Math.round(busiestDay.distanceKm * 10) / 10,
              journeysCount: busiestDay.journeysCount
            }
          : null,
        longestJourney: m.longestJourney,
        topPlace: topPlace ? { name: topPlace.displayName, visits: topPlaceCount } : null,
        observation
      };
    });
  }

  /**
   * Main pure analytics entry point.
   * Accepts a normalized timeline (from TimelineNormalizer) + selectedYear ('ALL' or YYYY).
   */
  function analyzeTimeline(normalized, selectedYear = 'ALL') {
    const isAllYears = selectedYear === 'ALL' || !selectedYear;
    const yearNum = isAllYears ? null : parseInt(selectedYear, 10);

    const journeys = isAllYears
      ? normalized.journeys
      : normalized.journeys.filter(j => j.year === yearNum);

    const visits = isAllYears
      ? normalized.visits
      : normalized.visits.filter(v => v.year === yearNum);

    const priorVisits = isAllYears
      ? []
      : normalized.visits.filter(v => v.year < yearNum);

    const hasPriorYearData = !isAllYears && normalized.meta.availableYears.some(y => y < yearNum);

    // Date coverage & partial-year detection
    const activeDaySet = new Set();
    const activeMonthsSet = new Set();
    let firstEventMs = Infinity;
    let lastEventMs = -Infinity;
    for (const j of journeys) {
      activeDaySet.add(j.dateKey);
      activeMonthsSet.add(j.month);
      if (j.startMs < firstEventMs) firstEventMs = j.startMs;
      if (j.endMs > lastEventMs) lastEventMs = j.endMs;
    }
    for (const v of visits) {
      activeDaySet.add(v.dateKey);
      activeMonthsSet.add(v.month);
      if (v.startMs < firstEventMs) firstEventMs = v.startMs;
      if (v.endMs > lastEventMs) lastEventMs = v.endMs;
    }

    const activeTravelDays = activeDaySet.size;
    const calendarSpanDays = Number.isFinite(firstEventMs)
      ? Math.max(1, Math.round((lastEventMs - firstEventMs) / 86400000) + 1)
      : 0;
    const isPartialYear = !isAllYears && (activeMonthsSet.size < 10 || calendarSpanDays < 270);

    // Cluster visits & detect home
    const clusters = clusterVisits(visits);
    const home = detectHomeCluster(clusters);

    // Core totals
    let totalDistanceKm = 0;
    let measuredDistanceKm = 0;
    let bridgedDistanceKm = 0;
    let totalTravelTimeMs = 0;
    let measuredDurationCount = 0;
    let flightsCount = 0;
    let flightDistanceKm = 0;
    let groundLongTrips = 0;
    let longestJourneyObj = null;

    const modeMap = new Map();
    const weekdayProfile = WEEKDAYS_FULL.map((name, idx) => ({
      dayIndex: idx,
      name,
      shortName: WEEKDAYS_SHORT[idx],
      journeys: 0,
      distanceKm: 0
    }));
    const timeBuckets = TIME_BUCKETS.map(b => ({ ...b, journeys: 0, distanceKm: 0 }));
    let reliableTzJourneys = 0;

    for (const j of journeys) {
      totalDistanceKm += j.distKm;
      if (j.sourceKind === 'bridged') bridgedDistanceKm += j.distKm;
      else measuredDistanceKm += j.distKm;

      if (j.sourceKind !== 'bridged' && j.durationMs > 0) {
        totalTravelTimeMs += j.durationMs;
        measuredDurationCount++;
      }

      if (j.isFlight) {
        flightsCount++;
        flightDistanceKm += j.distKm;
      } else if (j.distKm >= 50) {
        groundLongTrips++;
      }

      if (!longestJourneyObj || j.distKm > longestJourneyObj.distKm) {
        longestJourneyObj = j;
      }

      if (j.modeMeasured || j.isFlight) {
        const mEntry = modeMap.get(j.mode) || { mode: j.mode, label: MODE_LABELS[j.mode] || j.mode, count: 0, distanceKm: 0, durationMs: 0 };
        mEntry.count++;
        mEntry.distanceKm += j.distKm;
        mEntry.durationMs += j.durationMs;
        modeMap.set(j.mode, mEntry);
      }

      if (weekdayProfile[j.dayOfWeek]) {
        weekdayProfile[j.dayOfWeek].journeys++;
        weekdayProfile[j.dayOfWeek].distanceKm += j.distKm;
      }

      if (j.tzReliable) reliableTzJourneys++;
      for (const tb of timeBuckets) {
        if (tb.match(j.hour)) {
          tb.journeys++;
          tb.distanceKm += j.distKm;
          break;
        }
      }
    }

    // Unique cities & countries (strictly reliable matches from offline gazetteer + JSON addresses)
    const citySet = new Set();
    const countrySet = new Set();
    const cityCounts = new Map();

    function registerGeo(lat, lng, addrStr) {
      const m = matchCityCountry(lat, lng);
      if (m) {
        citySet.add(m.city);
        countrySet.add(m.country);
        cityCounts.set(m.city, (cityCounts.get(m.city) || 0) + 1);
        return;
      }
      if (addrStr) {
        const hints = parseAddressHints(addrStr);
        if (hints && hints.city) {
          citySet.add(hints.city);
          cityCounts.set(hints.city, (cityCounts.get(hints.city) || 0) + 1);
        }
        if (hints && hints.country) countrySet.add(hints.country);
      }
    }

    for (const c of clusters) {
      if (c.city) {
        citySet.add(c.city);
        cityCounts.set(c.city, (cityCounts.get(c.city) || 0) + c.visitCount);
      }
      if (c.country) countrySet.add(c.country);
    }
    for (const j of journeys) {
      registerGeo(j.pts[0][0], j.pts[0][1], '');
      registerGeo(j.pts[j.pts.length - 1][0], j.pts[j.pts.length - 1][1], '');
    }

    // Longest journey formatted summary
    let longestJourneyMetric = unavailable('No journeys recorded');
    if (longestJourneyObj) {
      const sPt = longestJourneyObj.pts[0];
      const ePt = longestJourneyObj.pts[longestJourneyObj.pts.length - 1];
      const sGeo = matchCityCountry(sPt[0], sPt[1]);
      const eGeo = matchCityCountry(ePt[0], ePt[1]);
      longestJourneyMetric = metric({
        id: longestJourneyObj.id,
        distKm: Math.round(longestJourneyObj.distKm * 10) / 10,
        durationMs: longestJourneyObj.durationMs,
        mode: longestJourneyObj.mode,
        modeLabel: MODE_LABELS[longestJourneyObj.mode] || 'Travel',
        isFlight: longestJourneyObj.isFlight,
        dateKey: longestJourneyObj.dateKey,
        dateLabel: formatDateShort(longestJourneyObj.dateKey),
        startHour: longestJourneyObj.hour,
        tzReliable: longestJourneyObj.tzReliable,
        fromCity: sGeo ? sGeo.city : null,
        toCity: eGeo ? eGeo.city : null,
        pts: longestJourneyObj.pts
      }, longestJourneyObj.inferred ? 'inferred' : 'measured');
    }

    // Monthly recap & most active month
    const monthly = buildMonthlyRecap(journeys, visits, clusters);
    const activeMonthsList = monthly.filter(m => m.hasData);
    const bestMonth = activeMonthsList.slice().sort((a, b) => b.distanceKm - a.distanceKm || b.journeysCount - a.journeysCount)[0] || null;
    const mostActiveMonth = bestMonth
      ? metric({ monthIndex: bestMonth.monthIndex, name: bestMonth.name, shortName: bestMonth.shortName, distanceKm: bestMonth.distanceKm, journeysCount: bestMonth.journeysCount }, 'measured')
      : unavailable('No monthly travel data');

    // Most active weekday (all 7 days)
    const bestDayAll = weekdayProfile.slice().sort((a, b) => b.journeys - a.journeys || b.distanceKm - a.distanceKm)[0];
    const mostActiveDay = bestDayAll && bestDayAll.journeys > 0
      ? metric({ dayIndex: bestDayAll.dayIndex, name: bestDayAll.name, journeys: bestDayAll.journeys, distanceKm: Math.round(bestDayAll.distanceKm * 10) / 10 }, 'measured')
      : unavailable('No journeys recorded');

    // Most active time of day
    const bestBucket = timeBuckets.slice().sort((a, b) => b.journeys - a.journeys)[0];
    const tzTrusted = journeys.length > 0 && (reliableTzJourneys / journeys.length >= 0.4 || journeys.length >= 5);
    const mostActiveTimeOfDay = bestBucket && bestBucket.journeys > 0 && tzTrusted
      ? metric({
          id: bestBucket.id,
          label: bestBucket.label,
          range: bestBucket.range,
          journeys: bestBucket.journeys,
          sharePct: Math.round((bestBucket.journeys / Math.max(1, journeys.length)) * 100)
        }, reliableTzJourneys > 0 ? 'measured' : 'inferred')
      : unavailable('Time-of-day data unavailable');

    // Mode breakdown & top mode
    const modeBreakdown = Array.from(modeMap.values())
      .sort((a, b) => b.count - a.count || b.distanceKm - a.distanceKm)
      .map(m => ({
        ...m,
        distanceKm: Math.round(m.distanceKm * 10) / 10,
        sharePct: Math.round((m.count / Math.max(1, journeys.length)) * 100)
      }));
    const topTransportMode = modeBreakdown.length > 0
      ? metric(modeBreakdown[0], 'measured')
      : unavailable('Transport mode not recorded in this export');

    // Longest continuous stay away from home
    const longestStayAwayFromHome = computeLongestAwayStay(home, journeys, visits);

    // Favourite Places analysis (Section 3)
    const sortedClusters = clusters.slice().sort((a, b) => b.visitCount - a.visitCount || b.totalDurationMs - a.totalDurationMs);
    const nonHomeClusters = sortedClusters.filter(c => !c.isHome);

    const serializePlace = c => ({
      id: c.id,
      name: c.displayName,
      rawName: c.name,
      labelProvenance: c.labelProvenance,
      city: c.city,
      country: c.country,
      neighbourhood: c.neighbourhood,
      lat: c.lat,
      lng: c.lng,
      isHome: c.isHome,
      visitCount: c.visitCount,
      totalHours: Math.round((c.totalDurationMs / 3600000) * 10) / 10,
      weekdayVisits: c.weekdayVisits,
      weekendVisits: c.weekendVisits,
      maxMonthlyVisits: c.maxMonthlyVisits,
      maxMonthlyName: MONTHS_FULL[c.maxMonthlyIndex]
    });

    const mostVisitedOutsideHome = nonHomeClusters.length > 0
      ? metric(serializePlace(nonHomeClusters[0]), nonHomeClusters[0].hasSemanticVisit ? 'measured' : 'inferred')
      : unavailable('No non-home places recorded');

    const byDurationNonHome = nonHomeClusters.slice().filter(c => c.totalDurationMs > 0).sort((a, b) => b.totalDurationMs - a.totalDurationMs);
    const byDurationAll = sortedClusters.slice().filter(c => c.totalDurationMs > 0).sort((a, b) => b.totalDurationMs - a.totalDurationMs);
    const longestDurCandidate = byDurationNonHome[0] || byDurationAll[0] || null;
    const longestDurationLocation = longestDurCandidate
      ? metric(serializePlace(longestDurCandidate), longestDurCandidate.hasSemanticVisit ? 'measured' : 'inferred')
      : unavailable('Visit duration not available');

    const revisitedCandidates = nonHomeClusters.filter(c => c.visitCount >= 2);
    const mostRevisitedLocation = revisitedCandidates.length > 0
      ? metric(serializePlace(revisitedCandidates[0]), revisitedCandidates[0].hasSemanticVisit ? 'measured' : 'inferred')
      : unavailable('No revisited locations recorded');

    const oneTimeClusters = nonHomeClusters.filter(c => c.visitCount === 1);

    // New places discovered during the year (only when prior-year data exists in export)
    let newPlacesDiscovered = unavailable('Requires prior-year history in this export to compare');
    if (hasPriorYearData && nonHomeClusters.length > 0) {
      const priorGrid = new Map();
      const CELL = 0.0025;
      for (const pv of priorVisits) {
        const key = `${Math.floor(pv.lat / CELL)}_${Math.floor(pv.lng / CELL)}`;
        if (!priorGrid.has(key)) priorGrid.set(key, []);
        priorGrid.get(key).push(pv);
      }
      const discovered = [];
      for (const c of nonHomeClusters) {
        const cx = Math.floor(c.lat / CELL);
        const cy = Math.floor(c.lng / CELL);
        let seenBefore = false;
        for (let dx = -1; dx <= 1 && !seenBefore; dx++) {
          for (let dy = -1; dy <= 1 && !seenBefore; dy++) {
            const bucket = priorGrid.get(`${cx + dx}_${cy + dy}`);
            if (!bucket) continue;
            for (const pv of bucket) {
              if ((c.placeId && pv.placeId && c.placeId === pv.placeId) || haversineKm(c.lat, c.lng, pv.lat, pv.lng) <= 0.2) {
                seenBefore = true;
                break;
              }
            }
          }
        }
        if (!seenBefore) discovered.push(c);
      }
      newPlacesDiscovered = metric({
        count: discovered.length,
        sharePct: Math.round((discovered.length / Math.max(1, nonHomeClusters.length)) * 100),
        highlights: discovered.slice(0, 5).map(serializePlace)
      }, 'measured');
    }

    const weekdayDestCandidate = nonHomeClusters.slice().filter(c => c.weekdayVisits > 0).sort((a, b) => b.weekdayVisits - a.weekdayVisits)[0] || null;
    const mostFrequentWeekdayDestination = weekdayDestCandidate
      ? metric(serializePlace(weekdayDestCandidate), weekdayDestCandidate.hasSemanticVisit ? 'measured' : 'inferred')
      : unavailable('No weekday destinations recorded');

    const hoodCounts = new Map();
    for (const c of nonHomeClusters) {
      if (!c.neighbourhood) continue;
      const key = c.city ? `${c.neighbourhood}, ${c.city}` : c.neighbourhood;
      hoodCounts.set(key, (hoodCounts.get(key) || 0) + c.visitCount);
    }
    const topHood = Array.from(hoodCounts.entries()).sort((a, b) => b[1] - a[1])[0] || null;
    const mostFrequentNeighbourhood = topHood
      ? metric({ name: topHood[0], visits: topHood[1] }, 'measured')
      : unavailable('Neighbourhood addresses not present in this export');

    // Lifestyle & routine (Section 6)
    const lifestyle = computeLifestyleAndRoutine(home, journeys, visits, clusters, weekdayProfile);

    // Personality scoring inputs (Section 4)
    const weekendKm = weekdayProfile[0].distanceKm + weekdayProfile[6].distanceKm;
    const weekendJourneys = weekdayProfile[0].journeys + weekdayProfile[6].journeys;
    const weekendDistanceShare = totalDistanceKm > 0 ? weekendKm / totalDistanceKm : 0;
    const weekendJourneyShare = journeys.length > 0 ? weekendJourneys / journeys.length : 0;
    const nightBucket = timeBuckets.find(b => b.id === 'night');
    const nightJourneyShare = journeys.length > 0 && nightBucket ? nightBucket.journeys / journeys.length : 0;
    const activeModesCount = modeBreakdown
      .filter(m => ['walking', 'running', 'cycling', 'train', 'bus', 'transit'].includes(m.mode))
      .reduce((acc, m) => acc + m.count, 0);
    const activeModesShare = journeys.length > 0 ? activeModesCount / journeys.length : 0;
    const totalVisitsCount = clusters.reduce((acc, c) => acc + c.visitCount, 0);
    const top3Visits = sortedClusters.slice(0, 3).reduce((acc, c) => acc + c.visitCount, 0);
    const top3RepeatShare = totalVisitsCount > 0 ? top3Visits / totalVisitsCount : 0;
    const homeVisitShare = home && totalVisitsCount > 0 ? home.visitCount / totalVisitsCount : 0;
    const eveningWeekendVenues = nonHomeClusters.filter(c => c.weekendVisits > 0 || c.overnightVisits > 0).length;

    const personality = classifyPersonality({
      totalDistanceKm,
      totalJourneys: journeys.length,
      flightsCount,
      flightDistanceShare: totalDistanceKm > 0 ? flightDistanceKm / totalDistanceKm : 0,
      uniqueCitiesCount: citySet.size,
      uniqueCountriesCount: countrySet.size,
      uniquePlacesCount: clusters.length,
      activeDays: activeTravelDays,
      weekendDistanceShare,
      weekendJourneyShare,
      nightJourneyShare,
      nightReliable: tzTrusted,
      activeModesShare,
      groundLongTrips,
      top3RepeatShare,
      homeVisitShare,
      nonHomePlaceCount: nonHomeClusters.length,
      eveningWeekendVenues
    });

    // Build compact sample routes for Wrapped mini-maps (top 250 simplified journeys max)
    const mapRoutes = journeys.slice(0, 400).map(j => ({
      isFlight: j.isFlight,
      month: j.month,
      distKm: j.distKm,
      pts: j.pts
    }));

    return {
      meta: {
        yearLabel: isAllYears
          ? (normalized.meta.availableYears.length > 1
              ? `${normalized.meta.availableYears[0]}–${normalized.meta.availableYears[normalized.meta.availableYears.length - 1]}`
              : String(normalized.meta.availableYears[0] || 'All Time'))
          : String(yearNum),
        selectedYear: isAllYears ? 'ALL' : String(yearNum),
        format: normalized.meta.format,
        isRawGpsOnly: normalized.meta.isRawGpsOnly,
        isPartialYear,
        activeMonthsCount: activeMonthsSet.size,
        calendarSpanDays,
        hasPriorYearData,
        warnings: normalized.meta.warnings.slice()
      },
      stats: {
        totalDistanceKm: metric(Math.round(totalDistanceKm * 10) / 10, bridgedDistanceKm > 0 ? 'inferred' : 'measured'),
        measuredDistanceKm: Math.round(measuredDistanceKm * 10) / 10,
        bridgedDistanceKm: Math.round(bridgedDistanceKm * 10) / 10,
        earthCircumferencePct: Math.round((totalDistanceKm / EARTH_CIRCUMFERENCE_KM) * 1000) / 10,
        totalJourneys: metric(journeys.length, normalized.meta.isRawGpsOnly ? 'inferred' : 'measured'),
        flightsCount,
        totalPlacesVisited: clusters.length > 0
          ? metric(clusters.length, normalized.meta.isRawGpsOnly ? 'inferred' : 'measured')
          : unavailable('No place visits recorded'),
        uniqueCities: citySet.size > 0
          ? metric({ count: citySet.size, list: Array.from(cityCounts.entries()).sort((a, b) => b[1] - a[1]).map(e => e[0]) }, 'inferred')
          : unavailable('No reliably identifiable cities'),
        uniqueCountries: countrySet.size > 0
          ? metric({ count: countrySet.size, list: Array.from(countrySet) }, 'inferred')
          : unavailable('No reliably identifiable countries'),
        totalTravelTimeMs: measuredDurationCount > 0
          ? metric(totalTravelTimeMs, 'measured')
          : unavailable('Journey durations not recorded'),
        activeTravelDays: activeTravelDays > 0
          ? metric(activeTravelDays, 'measured')
          : unavailable('No active days recorded'),
        longestJourney: longestJourneyMetric,
        longestStayAwayFromHome,
        mostActiveMonth,
        mostActiveWeekday: mostActiveDay,
        mostActiveTimeOfDay,
        avgDailyDistanceKm: activeTravelDays > 0
          ? metric(Math.round((totalDistanceKm / activeTravelDays) * 10) / 10, 'measured')
          : unavailable('No active travel days'),
        avgJourneyDurationMs: measuredDurationCount > 0
          ? metric(Math.round(totalTravelTimeMs / measuredDurationCount), 'measured')
          : unavailable('Journey durations not recorded'),
        topTransportMode
      },
      places: {
        home: home ? { ...serializePlace(home), homeProvenance: home.homeProvenance } : null,
        topLocations: sortedClusters.slice(0, 8).map(serializePlace),
        topNonHomeLocations: nonHomeClusters.slice(0, 6).map(serializePlace),
        mostVisitedOutsideHome,
        longestDurationLocation,
        mostRevisitedLocation,
        oneTimePlacesCount: oneTimeClusters.length,
        oneTimePlacesSample: oneTimeClusters.slice(0, 5).map(serializePlace),
        newPlacesDiscovered,
        mostFrequentWeekdayDestination,
        mostFrequentNeighbourhood
      },
      personality,
      lifestyle: {
        ...lifestyle,
        modeBreakdown,
        weekdayProfile: weekdayProfile.map(d => ({ ...d, distanceKm: Math.round(d.distanceKm * 10) / 10 })),
        timeBuckets: timeBuckets.map(b => ({
          id: b.id,
          label: b.label,
          range: b.range,
          journeys: b.journeys,
          distanceKm: Math.round(b.distanceKm * 10) / 10
        })),
        weekendDistanceSharePct: Math.round(weekendDistanceShare * 100),
        weekendJourneySharePct: Math.round(weekendJourneyShare * 100)
      },
      monthly,
      mapRoutes
    };
  }

  return {
    MONTHS_FULL,
    MONTHS_SHORT,
    WEEKDAYS_FULL,
    WEEKDAYS_SHORT,
    MODE_LABELS,
    clusterVisits,
    detectHomeCluster,
    classifyPersonality,
    analyzeTimeline
  };
});
