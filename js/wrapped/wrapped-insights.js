/**
 * Travel Wrapped — Conditional Playful Insight Generator
 * Reusable rule-based templates • Strict data-sufficiency guards • Zero hallucinated stats
 * 100% Client-Side • UMD (Browser / Worker / Node)
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TravelWrappedInsights = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';

  function formatHour12(h) {
    const h24 = ((h % 24) + 24) % 24;
    const suffix = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h12} ${suffix}`;
  }

  /**
   * Reusable conditional insight rules.
   * Each rule returns either null (insufficient data) or a structured insight card payload.
   */
  const INSIGHT_RULES = [
    // 1. Favourite non-home destination loyalty
    {
      id: 'fav_destination_loyal',
      category: 'places',
      priority: 95,
      evaluate(report) {
        const fav = report.places.mostVisitedOutsideHome;
        if (!fav.available || !fav.value) return null;
        const p = fav.value;
        if (p.visitCount < 5) return null;
        const isNamed = p.labelProvenance === 'measured';
        const label = isNamed ? p.name : 'your #1 non-home spot';
        const quip =
          p.visitCount >= 40
            ? 'At this point they probably have a seat with your name on it.'
            : p.visitCount >= 18
              ? 'Safe to say you did not need Google Maps to find the way there.'
              : 'Clearly a trusted favourite on your rotation.';
        return {
          id: 'fav_destination_loyal',
          category: 'places',
          tag: 'LOYAL REGULAR',
          headline: `You visited ${label} ${p.visitCount} times.`,
          detail: quip,
          statValue: `${p.visitCount}×`,
          statLabel: label,
          provenance: fav.provenance
        };
      }
    },

    // 2. Single-month obsession at one place
    {
      id: 'monthly_place_binge',
      category: 'places',
      priority: 88,
      evaluate(report) {
        const candidates = (report.places.topNonHomeLocations || []).filter(p => p.maxMonthlyVisits >= 8);
        if (!candidates.length) return null;
        const best = candidates.slice().sort((a, b) => b.maxMonthlyVisits - a.maxMonthlyVisits)[0];
        const label = best.labelProvenance === 'measured' ? best.name : 'the same spot';
        return {
          id: 'monthly_place_binge',
          category: 'places',
          tag: 'PEAK OBSESSION',
          headline: `You went to ${label} ${best.maxMonthlyVisits} times in ${best.maxMonthlyName} alone.`,
          detail: 'Were you visiting, or did you secretly move in for the month?',
          statValue: `${best.maxMonthlyVisits}×`,
          statLabel: `in ${best.maxMonthlyName}`,
          provenance: 'measured'
        };
      }
    },

    // 3. Weekend vs weekday distance ratio (normalized per day!)
    {
      id: 'weekend_vs_weekday_km',
      category: 'habits',
      priority: 90,
      evaluate(report) {
        const wp = report.lifestyle.weekdayProfile || [];
        if (report.stats.totalJourneys.value < 12) return null;
        const wkdayKm = wp.slice(1, 6).reduce((a, d) => a + d.distanceKm, 0);
        const wkendKm = (wp[0]?.distanceKm || 0) + (wp[6]?.distanceKm || 0);
        const wkdayPerDay = wkdayKm / 5;
        const wkendPerDay = wkendKm / 2;
        if (wkdayPerDay < 1 || wkendPerDay < 5) return null;

        const ratio = wkendPerDay / wkdayPerDay;
        if (ratio >= 1.35) {
          return {
            id: 'weekend_vs_weekday_km',
            category: 'habits',
            tag: 'WEEKEND ENERGY',
            headline: `You travelled ${ratio.toFixed(1)}× farther per day on weekends than weekdays.`,
            detail: 'Monday to Friday was warm-up. Saturday and Sunday were the actual tour.',
            statValue: `${ratio.toFixed(1)}×`,
            statLabel: 'Weekend / Weekday',
            provenance: 'measured'
          };
        }
        if (ratio <= 0.55 && wkdayPerDay >= 10) {
          return {
            id: 'weekday_grinder',
            category: 'habits',
            tag: 'WEEKDAY MOVER',
            headline: `Weekdays accounted for ${100 - report.lifestyle.weekendDistanceSharePct}% of your distance.`,
            detail: 'When the weekend arrived, you actually gave your map a break.',
            statValue: `${100 - report.lifestyle.weekendDistanceSharePct}%`,
            statLabel: 'Mon–Fri Distance',
            provenance: 'measured'
          };
        }
        return null;
      }
    },

    // 4. Busiest day of the week
    {
      id: 'busiest_day_of_week',
      category: 'habits',
      priority: 82,
      evaluate(report) {
        const best = report.stats.mostActiveWeekday;
        const total = report.stats.totalJourneys.value || 0;
        if (!best.available || total < 10) return null;
        const share = Math.round((best.value.journeys / total) * 100);
        if (share < 17) return null; // Meaningful lift above 14.3% uniform
        const isWeekend = best.value.dayIndex === 0 || best.value.dayIndex === 6;
        return {
          id: 'busiest_day_of_week',
          category: 'habits',
          tag: 'POWER DAY',
          headline: `Your busiest travel day was ${best.value.name}.`,
          detail: isWeekend
            ? `${best.value.journeys} journeys and ${Math.round(best.value.distanceKm).toLocaleString()} km — ${best.value.name}s never stood a chance of being quiet.`
            : `${best.value.journeys} journeys logged on ${best.value.name}s (${share}% of your year).`,
          statValue: best.value.name.slice(0, 3).toUpperCase(),
          statLabel: `${best.value.journeys} journeys`,
          provenance: 'measured'
        };
      }
    },

    // 5. Total hours spent travelling
    {
      id: 'total_hours_in_motion',
      category: 'stats',
      priority: 86,
      evaluate(report) {
        const tm = report.stats.totalTravelTimeMs;
        if (!tm.available || tm.value < 3 * 3600000) return null;
        const hours = Math.round(tm.value / 3600000);
        const days = (hours / 24).toFixed(1);
        const movies = Math.max(1, Math.round(hours / 2));
        return {
          id: 'total_hours_in_motion',
          category: 'stats',
          tag: 'TIME IN MOTION',
          headline: `You spent ${hours.toLocaleString()} hours travelling.`,
          detail:
            hours >= 24
              ? `That's ${days} full days in transit — enough time to watch roughly ${movies.toLocaleString()} movies back to back.`
              : `That's enough transit time to binge ${movies} feature-length movies.`,
          statValue: `${hours.toLocaleString()}h`,
          statLabel: hours >= 24 ? `${days} full days` : 'Measured travel time',
          provenance: 'measured'
        };
      }
    },

    // 6. Longest journey started before sunrise or late at night
    {
      id: 'longest_journey_hour',
      category: 'journey',
      priority: 85,
      evaluate(report) {
        const lj = report.stats.longestJourney;
        if (!lj.available || !lj.value || lj.value.distKm < 50 || !lj.value.tzReliable) return null;
        const h = lj.value.startHour;
        const kmStr = `${Math.round(lj.value.distKm).toLocaleString()} km`;
        if (h >= 3 && h < 6) {
          return {
            id: 'longest_journey_hour',
            category: 'journey',
            tag: 'EARLY BIRD',
            headline: `Your longest journey (${kmStr}) started before sunrise.`,
            detail: `You were already moving around ${formatHour12(h)} on ${lj.value.dateLabel}. Bold move.`,
            statValue: formatHour12(h),
            statLabel: lj.value.dateLabel,
            provenance: 'measured'
          };
        }
        if (h >= 22 || h < 3) {
          return {
            id: 'longest_journey_hour',
            category: 'journey',
            tag: 'RED-EYE ENERGY',
            headline: `Your longest journey (${kmStr}) kicked off after dark.`,
            detail: `Departing around ${formatHour12(h)} on ${lj.value.dateLabel} — sleep is clearly negotiable.`,
            statValue: formatHour12(h),
            statLabel: lj.value.dateLabel,
            provenance: 'measured'
          };
        }
        return null;
      }
    },

    // 7. Routine change over the year (H1 vs H2)
    {
      id: 'routine_shift_year',
      category: 'habits',
      priority: 84,
      evaluate(report) {
        const rs = report.lifestyle.routineShift;
        if (!rs.available || !rs.value || !rs.value.significant) return null;
        const v = rs.value;
        if (v.cityChanged) {
          return {
            id: 'routine_shift_year',
            category: 'habits',
            tag: 'PLOT TWIST',
            headline: `Your travel routine shifted from ${v.topH1City} to ${v.topH2City} mid-year.`,
            detail: 'Two halves of the year, two very different home bases on your map.',
            statValue: `${v.topH1City} → ${v.topH2City}`,
            statLabel: 'H1 vs H2 Hub',
            provenance: 'measured'
          };
        }
        const dir = v.kmChangePct > 0 ? 'ramped up' : 'calmed down';
        const pct = Math.abs(v.kmChangePct);
        return {
          id: 'routine_shift_year',
          category: 'habits',
          tag: 'ROUTINE SHIFT',
          headline: `Your travel pace ${dir} by ${pct}% in the second half of the year.`,
          detail: `From ${v.h1KmPerMonth.toLocaleString()} km/month early on to ${v.h2KmPerMonth.toLocaleString()} km/month later in the year.`,
          statValue: `${v.kmChangePct > 0 ? '+' : ''}${v.kmChangePct}%`,
          statLabel: 'H2 vs H1 Distance',
          provenance: 'measured'
        };
      }
    },

    // 8. Around-the-Earth distance benchmark
    {
      id: 'earth_orbit_pct',
      category: 'stats',
      priority: 80,
      evaluate(report) {
        const km = report.stats.totalDistanceKm.value || 0;
        if (km < 400) return null;
        const pct = report.stats.earthCircumferencePct;
        const laps = (km / 40075).toFixed(2);
        return {
          id: 'earth_orbit_pct',
          category: 'stats',
          tag: 'PLANETARY SCALE',
          headline:
            pct >= 100
              ? `You travelled ${laps}× around planet Earth.`
              : `You covered ${pct}% of the Earth's circumference.`,
          detail: `${Math.round(km).toLocaleString()} km logged across ${report.stats.totalJourneys.value.toLocaleString()} journeys.`,
          statValue: pct >= 100 ? `${laps}×` : `${pct}%`,
          statLabel: 'Around Earth',
          provenance: report.stats.totalDistanceKm.provenance
        };
      }
    },

    // 9. One-time places (curious sampler)
    {
      id: 'one_time_sampler',
      category: 'discoveries',
      priority: 76,
      evaluate(report) {
        const count = report.places.oneTimePlacesCount || 0;
        const totalPlaces = report.stats.totalPlacesVisited.value || 0;
        if (count < 6 || totalPlaces < 8) return null;
        const pct = Math.round((count / totalPlaces) * 100);
        return {
          id: 'one_time_sampler',
          category: 'discoveries',
          tag: 'ONE-TIME STOPS',
          headline: `You visited ${count} places once and never went back.`,
          detail: `${pct}% of your spots were one-and-done appearances — zero commitment, maximum curiosity.`,
          statValue: `${count}`,
          statLabel: 'Single-visit spots',
          provenance: 'measured'
        };
      }
    },

    // 10. Longest streak away from home
    {
      id: 'longest_away_streak',
      category: 'discoveries',
      priority: 83,
      evaluate(report) {
        const away = report.stats.longestStayAwayFromHome;
        if (!away.available || !away.value || away.value.days < 3) return null;
        const dests = away.value.destinations && away.value.destinations.length
          ? ` including ${away.value.destinations.slice(0, 3).join(', ')}`
          : '';
        return {
          id: 'longest_away_streak',
          category: 'discoveries',
          tag: 'GREAT ESCAPE',
          headline: `Your longest stretch away from home lasted ${away.value.days} days.`,
          detail: `An unbroken adventure away from your base${dests}.`,
          statValue: `${away.value.days}d`,
          statLabel: 'Away from home',
          provenance: away.provenance
        };
      }
    },

    // 11. Late-night mover
    {
      id: 'late_night_trips',
      category: 'habits',
      priority: 78,
      evaluate(report) {
        const total = report.stats.totalJourneys.value || 0;
        if (total < 15 || !report.stats.mostActiveTimeOfDay.available) return null;
        const night = (report.lifestyle.timeBuckets || []).find(b => b.id === 'night');
        if (!night) return null;
        const pct = Math.round((night.journeys / total) * 100);
        if (pct < 20 || night.journeys < 5) return null;
        return {
          id: 'late_night_trips',
          category: 'habits',
          tag: 'AFTER HOURS',
          headline: `${pct}% of your journeys happened after 9 PM.`,
          detail: `${night.journeys} late-night trips — your timeline clearly prefers streetlights over rush hour.`,
          statValue: `${pct}%`,
          statLabel: '9 PM – 5 AM Trips',
          provenance: report.stats.mostActiveTimeOfDay.provenance
        };
      }
    },

    // 12. Frequent flights quip
    {
      id: 'flights_logged',
      category: 'journey',
      priority: 81,
      evaluate(report) {
        const f = report.stats.flightsCount || 0;
        if (f < 2) return null;
        return {
          id: 'flights_logged',
          category: 'journey',
          tag: 'BOARDING CALL',
          headline: `You took ${f} flights this year.`,
          detail:
            f >= 10
              ? 'You probably know the exact walk time to every gate by muscle memory.'
              : 'Enough takeoff climbs to make airplane mode feel like a lifestyle.',
          statValue: `${f}`,
          statLabel: 'Flights',
          provenance: report.stats.bridgedDistanceKm > 0 ? 'inferred' : 'measured'
        };
      }
    }
  ];

  /**
   * Generate all supported insights from a Wrapped analytics report.
   */
  function generateInsights(report) {
    if (!report || !report.stats) return { featured: [], all: [] };

    const results = [];
    for (let i = 0; i < INSIGHT_RULES.length; i++) {
      const rule = INSIGHT_RULES[i];
      try {
        const out = rule.evaluate(report);
        if (out) {
          results.push({ ...out, priority: rule.priority });
        }
      } catch (_) {
        // Never allow a single insight template to crash wrapped generation
      }
    }

    results.sort((a, b) => b.priority - a.priority);
    return {
      featured: results.slice(0, 5),
      all: results
    };
  }

  return {
    INSIGHT_RULES,
    generateInsights
  };
});
