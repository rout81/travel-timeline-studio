/**
 * Travel Wrapped — 1080x1920 Editorial Story Canvas Renderer
 * Powers live animated stories, individual PNG card downloads, social summary cards,
 * and 9:16 1080x1920 Wrapped video export.
 * 100% Client-Side • Zero External Assets Required • UMD (Browser / Node)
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
    root.TravelWrappedCanvas = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (Geo) {
  'use strict';

  const W = 1080;
  const H = 1920;
  const { clamp, latLngToWorld } = Geo;

  const SLIDE_DEFS = [
    { id: 'intro', title: 'Your Year in Travel', durationSec: 3.4 },
    { id: 'distance', title: 'Total Distance', durationSec: 3.8 },
    { id: 'places', title: 'Favourite Destinations', durationSec: 4.0 },
    { id: 'personality', title: 'Travel Personality', durationSec: 4.2 },
    { id: 'month', title: 'Most Active Month', durationSec: 3.8 },
    { id: 'longest', title: 'Longest Journey', durationSec: 4.0 },
    { id: 'habits', title: 'Travel Habits', durationSec: 4.0 },
    { id: 'insights', title: 'Surprising Stats', durationSec: 4.2 },
    { id: 'discoveries', title: 'Biggest Discoveries', durationSec: 3.8 },
    { id: 'summary', title: 'Year Summary', durationSec: 4.6 }
  ];

  function easeOutCubic(t) {
    const x = clamp(t, 0, 1);
    return 1 - Math.pow(1 - x, 3);
  }

  function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function formatDuration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return 'Unavailable';
    const totalMin = Math.round(ms / 60000);
    if (totalMin < 60) return `${totalMin} min`;
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h >= 100) return `${h.toLocaleString()} hrs`;
    return m > 0 ? `${h}h ${m}m` : `${h} hrs`;
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function fitFont(ctx, text, maxWidth, maxSize, weight = 900, minSize = 22) {
    let size = maxSize;
    const str = String(text || '');
    while (size > minSize) {
      ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
      if (ctx.measureText(str).width <= maxWidth) break;
      size -= 2;
    }
    ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
    return size;
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 3) {
    if (!text) return [];
    const words = String(text).split(/\s+/);
    const lines = [];
    let current = '';
    for (let i = 0; i < words.length; i++) {
      const test = current ? `${current} ${words[i]}` : words[i];
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = words[i];
        if (lines.length >= maxLines - 1) {
          // Join remainder and truncate cleanly
          const rest = [current, ...words.slice(i + 1)].join(' ');
          let trimmed = rest;
          while (trimmed.length > 4 && ctx.measureText(trimmed + '…').width > maxWidth) {
            trimmed = trimmed.slice(0, -1);
          }
          lines.push(trimmed === rest ? rest : trimmed.trim() + '…');
          return lines;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
    const lines = wrapLines(ctx, text, maxWidth, maxLines);
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], x, y + i * lineHeight);
    }
    return y + lines.length * lineHeight;
  }

  function drawGlassCard(ctx, x, y, w, h, radius = 32, bg = 'rgba(10, 14, 24, 0.56)', border = 'rgba(255, 255, 255, 0.14)') {
    ctx.save();
    roundRect(ctx, x, y, w, h, radius);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function drawPill(ctx, x, y, text, bg, textColor, borderColor) {
    ctx.save();
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 40;
    const ph = 48;
    roundRect(ctx, x, y, pw, ph, 24);
    ctx.fillStyle = bg;
    ctx.fill();
    if (borderColor) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + pw / 2, y + ph / 2 + 1);
    ctx.restore();
    return pw;
  }

  const routeWorldCache = new WeakMap();
  const vignetteCache = new WeakMap();

  function getCachedVignettes(ctx) {
    let v = vignetteCache.get(ctx);
    if (!v) {
      const topV = ctx.createLinearGradient(0, 0, 0, 260);
      topV.addColorStop(0, 'rgba(5, 8, 16, 0.52)');
      topV.addColorStop(1, 'rgba(5, 8, 16, 0)');
      const botV = ctx.createLinearGradient(0, H - 260, 0, H);
      botV.addColorStop(0, 'rgba(5, 8, 16, 0)');
      botV.addColorStop(1, 'rgba(5, 8, 16, 0.65)');
      v = { topV, botV };
      vignetteCache.set(ctx, v);
    }
    return v;
  }

  function getCachedWorldRoutes(routes) {
    if (!routes || !routes.length) return null;
    const cached = routeWorldCache.get(routes);
    if (cached) return cached;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const worldRoutes = [];
    for (let r = 0; r < routes.length; r++) {
      const pts = routes[r].pts;
      if (!pts || pts.length < 2) continue;
      const wPts = [];
      for (let i = 0; i < pts.length; i++) {
        const wp = latLngToWorld(pts[i][0], pts[i][1], 0);
        if (wp.x < minX) minX = wp.x;
        if (wp.x > maxX) maxX = wp.x;
        if (wp.y < minY) minY = wp.y;
        if (wp.y > maxY) maxY = wp.y;
        wPts.push(wp);
      }
      worldRoutes.push({ isFlight: routes[r].isFlight, wPts });
    }
    const result = { worldRoutes, minX, maxX, minY, maxY };
    routeWorldCache.set(routes, result);
    return result;
  }

  function drawGradientBackdrop(ctx, colors, p, orbColor = 'rgba(255,255,255,0.14)') {
    const grad = ctx.createLinearGradient(0, 0, W * 0.45, H);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(0.52, colors[1]);
    grad.addColorStop(1, colors[2]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle animated ambient glow orbs
    const drift = Math.sin(p * Math.PI) * 40;
    ctx.save();
    const g1 = ctx.createRadialGradient(W * 0.82, H * 0.18 + drift, 20, W * 0.82, H * 0.18 + drift, 520);
    g1.addColorStop(0, orbColor);
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W * 0.18, H * 0.82 - drift, 20, W * 0.18, H * 0.82 - drift, 560);
    g2.addColorStop(0, 'rgba(6, 10, 20, 0.55)');
    g2.addColorStop(1, 'rgba(6, 10, 20, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Crisp subtle top/bottom dark vignette for editorial legibility (cached per context)
    const { topV, botV } = getCachedVignettes(ctx);
    ctx.fillStyle = topV;
    ctx.fillRect(0, 0, W, 260);

    ctx.fillStyle = botV;
    ctx.fillRect(0, H - 260, W, 260);
    ctx.restore();
  }

  function drawHeaderAndFooter(ctx, report, slideLabel, customHandle) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '800 24px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText(`TRAVEL WRAPPED ${report.meta.yearLabel}`, 76, 118);

    ctx.textAlign = 'right';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.fillText(slideLabel.toUpperCase(), W - 76, 120);

    // Footer brand + optional handle
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.font = '700 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fillText('travel.satyaranjan.me', 76, H - 72);

    if (customHandle) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillText(customHandle, W - 76, H - 72);
    } else if (report.meta.isPartialYear) {
      ctx.textAlign = 'right';
      ctx.font = '600 20px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.fillText(`Partial Year (${report.meta.activeMonthsCount} mo recorded)`, W - 76, H - 72);
    }
    ctx.restore();
  }

  /**
   * Draw an animated dark mini-map of routes inside a rounded viewport box (100% offline-safe).
   */
  function drawMiniRouteMap(ctx, routes, box, progress, accentColor = '#22d3ee', highlightFlight = false) {
    const { x, y, w, h } = box;
    ctx.save();
    roundRect(ctx, x, y, w, h, 34);
    ctx.fillStyle = 'rgba(6, 10, 20, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();

    // Subtle map grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = x + 60; gx < x + w; gx += 75) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
    }
    for (let gy = y + 60; gy < y + h; gy += 75) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
    }

    if (!routes || !routes.length) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '600 24px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Route preview unavailable', x + w / 2, y + h / 2);
      ctx.restore();
      return;
    }

    // Use cached Mercator world coordinates + bounding box (zero per-frame trig)
    const cached = getCachedWorldRoutes(routes);
    if (!cached || !cached.worldRoutes.length) {
      ctx.restore();
      return;
    }
    const { worldRoutes, minX, maxX, minY, maxY } = cached;

    const spanX = Math.max(maxX - minX, 0.004);
    const spanY = Math.max(maxY - minY, 0.004);
    const pad = 68;
    const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const proj = wp => ({
      px: x + w / 2 + (wp.x - midX) * scale,
      py: y + h / 2 + (wp.y - midY) * scale
    });

    const animProg = easeOutCubic(clamp(progress * 1.15, 0, 1));
    const drawLimit = Math.max(1, Math.ceil(worldRoutes.length * animProg));

    for (let r = 0; r < drawLimit; r++) {
      const route = worldRoutes[r];
      const isLast = r === drawLimit - 1;
      const localP = worldRoutes.length === 1 ? animProg : (isLast ? clamp(worldRoutes.length * animProg - r, 0.2, 1) : 1);

      if (route.isFlight) {
        const p1 = proj(route.wPts[0]);
        const p2 = proj(route.wPts[route.wPts.length - 1]);
        const mx = (p1.px + p2.px) / 2;
        const my = (p1.py + p2.py) / 2;
        const dx = p2.px - p1.px;
        const dy = p2.py - p1.py;
        const dist = Math.hypot(dx, dy);
        const lift = clamp(dist * 0.24, 28, 140);
        // Perpendicular arc normal so both horizontal and North-South flights curve gracefully
        let nx = -dy / Math.max(1, dist);
        let ny = dx / Math.max(1, dist);
        if (Math.abs(dx) >= Math.abs(dy) && ny > 0) { nx = -nx; ny = -ny; }
        const cx = mx + nx * lift;
        const cy = my + ny * lift;

        ctx.beginPath();
        const steps = 36;
        for (let s = 0; s <= steps; s++) {
          const u = (s / steps) * localP;
          const bx = (1 - u) * (1 - u) * p1.px + 2 * (1 - u) * u * cx + u * u * p2.px;
          const by = (1 - u) * (1 - u) * p1.py + 2 * (1 - u) * u * cy + u * u * p2.py;
          if (s === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        }
        ctx.strokeStyle = highlightFlight ? '#fb923c' : accentColor;
        ctx.lineWidth = highlightFlight ? 6 : 3.5;
        ctx.setLineDash([12, 8]);
        ctx.shadowColor = highlightFlight ? '#fb923c' : accentColor;
        ctx.shadowBlur = highlightFlight ? 16 : 6;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.shadowBlur = 0;

        // Endpoints
        if (highlightFlight) {
          const headX = (1 - localP) * (1 - localP) * p1.px + 2 * (1 - localP) * localP * cx + localP * localP * p2.px;
          const headY = (1 - localP) * (1 - localP) * p1.py + 2 * (1 - localP) * localP * cy + localP * localP * p2.py;
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(p1.px, p1.py, 7, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#fb923c';
          ctx.beginPath(); ctx.arc(headX, headY, 10, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        const pts = route.wPts.map(proj);
        const endIdx = Math.max(1, Math.floor((pts.length - 1) * localP));
        ctx.beginPath();
        ctx.moveTo(pts[0].px, pts[0].py);
        for (let i = 1; i <= endIdx; i++) {
          ctx.lineTo(pts[i].px, pts[i].py);
        }
        ctx.strokeStyle = highlightFlight ? '#22d3ee' : accentColor;
        ctx.lineWidth = highlightFlight ? 6 : 3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = highlightFlight ? 1 : 0.78;
        ctx.stroke();
        ctx.globalAlpha = 1;

        if (highlightFlight) {
          const head = pts[endIdx];
          ctx.fillStyle = '#ffffff';
          ctx.beginPath(); ctx.arc(pts[0].px, pts[0].py, 7, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#22d3ee';
          ctx.beginPath(); ctx.arc(head.px, head.py, 10, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // INDIVIDUAL SLIDE RENDERERS (1080x1920)
  // --------------------------------------------------------------------------
  function renderIntro(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#082f49', '#0f172a', '#05070e'], p, 'rgba(34, 211, 238, 0.25)');
    drawHeaderAndFooter(ctx, report, '01 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.55, 0, 1));
    const slideY = (1 - e) * 48;

    ctx.save();
    ctx.globalAlpha = e;
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 250 + slideY, 'YOUR ANNUAL RECAP', 'rgba(34, 211, 238, 0.18)', '#67e8f9', 'rgba(34, 211, 238, 0.45)');

    fitFont(ctx, report.meta.yearLabel, W - 152, 168, 900, 76);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(report.meta.yearLabel, 72, 470 + slideY);

    ctx.font = '800 58px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('Year in Travel.', 76, 548 + slideY);

    ctx.font = '500 32px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    drawWrappedText(
      ctx,
      'Every kilometre, favourite haunt, plot twist, and detour — decoded straight from your Google Maps Timeline.',
      76,
      625 + slideY,
      W - 152,
      46,
      3
    );
    ctx.restore();

    // Animated full-year route map preview
    drawMiniRouteMap(ctx, report.mapRoutes, { x: 76, y: 820, w: W - 152, h: 680 }, p, '#22d3ee', false);

    // Quick teaser metrics row
    const km = Math.round((report.stats.totalDistanceKm.value || 0) * easeOutCubic(p));
    const trips = Math.round((report.stats.totalJourneys.value || 0) * easeOutCubic(p));
    const days = report.stats.activeTravelDays.available ? Math.round(report.stats.activeTravelDays.value * easeOutCubic(p)) : null;

    const pills = [
      { val: `${km.toLocaleString()} km`, lbl: 'DISTANCE' },
      { val: `${trips.toLocaleString()}`, lbl: 'JOURNEYS' },
      { val: days !== null ? `${days}` : 'N/A', lbl: 'ACTIVE DAYS' }
    ];
    const cardW = (W - 152 - 32) / 3;
    pills.forEach((item, idx) => {
      const cx = 76 + idx * (cardW + 16);
      drawGlassCard(ctx, cx, 1546, cardW, 180, 26);
      ctx.save();
      ctx.textAlign = 'center';
      fitFont(ctx, item.val, cardW - 36, 42, 900, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(item.val, cx + cardW / 2, 1632);
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(item.lbl, cx + cardW / 2, 1678);
      ctx.restore();
    });
  }

  function renderDistance(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#0c4a6e', '#1e1b4b', '#090b10'], p, 'rgba(56, 189, 248, 0.28)');
    drawHeaderAndFooter(ctx, report, '02 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.65, 0, 1));
    const targetKm = report.stats.totalDistanceKm.value || 0;
    const shownKm = Math.round(targetKm * e);
    const earthPct = (report.stats.earthCircumferencePct * e).toFixed(1);

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 240, 'TOTAL DISTANCE', 'rgba(56, 189, 248, 0.2)', '#7dd3fc', 'rgba(56, 189, 248, 0.45)');

    ctx.font = '700 38px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('You moved across the map for', 76, 355);

    fitFont(ctx, shownKm.toLocaleString(), W - 152, 132, 900, 72);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${shownKm.toLocaleString()}`, 72, 505);
    ctx.font = '800 54px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#22d3ee';
    ctx.fillText('kilometres', 76, 582);

    // Earth circumference progress gauge card
    drawGlassCard(ctx, 76, 670, W - 152, 260, 32);
    ctx.font = '800 24px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('AROUND PLANET EARTH', 120, 738);

    const pctStr = `${earthPct}%`;
    ctx.font = '900 62px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(pctStr, 120, 818);
    const pctWidth = ctx.measureText(pctStr).width;

    ctx.font = '600 24px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    const earthNote = report.stats.earthCircumferencePct >= 100
      ? `${(targetKm / 40075).toFixed(2)} full laps around the equator`
      : 'of the 40,075 km equatorial circumference';
    const noteX = Math.min(410, 120 + pctWidth + 24);
    drawWrappedText(ctx, earthNote, noteX, 796, W - 120 - noteX, 30, 2);

    // Progress bar
    const barX = 120, barY = 868, barW = W - 240, barH = 20;
    roundRect(ctx, barX, barY, barW, barH, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    const fillW = Math.max(20, barW * clamp(report.stats.earthCircumferencePct / 100, 0, 1) * e);
    roundRect(ctx, barX, barY, fillW, barH, 10);
    const barGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
    barGrad.addColorStop(0, '#22d3ee');
    barGrad.addColorStop(1, '#a78bfa');
    ctx.fillStyle = barGrad;
    ctx.fill();

    // 2x2 Detailed Stats Grid
    const gridStats = [
      {
        lbl: 'TOTAL JOURNEYS',
        val: report.stats.totalJourneys.available ? report.stats.totalJourneys.value.toLocaleString() : 'Unavailable',
        sub: report.stats.flightsCount > 0 ? `Includes ${report.stats.flightsCount} flights` : 'All ground travel'
      },
      {
        lbl: 'TOTAL TRAVEL TIME',
        val: report.stats.totalTravelTimeMs.available ? formatDuration(report.stats.totalTravelTimeMs.value) : 'Unavailable',
        sub: report.stats.avgJourneyDurationMs.available ? `Avg ${formatDuration(report.stats.avgJourneyDurationMs.value)} / trip` : 'Duration unrecorded'
      },
      {
        lbl: 'AVG PER ACTIVE DAY',
        val: report.stats.avgDailyDistanceKm.available ? `${report.stats.avgDailyDistanceKm.value.toLocaleString()} km` : 'Unavailable',
        sub: report.stats.activeTravelDays.available ? `${report.stats.activeTravelDays.value} active travel days` : 'No daily span'
      },
      {
        lbl: 'PLACES VISITED',
        val: report.stats.totalPlacesVisited.available ? report.stats.totalPlacesVisited.value.toLocaleString() : 'Unavailable',
        sub: report.stats.uniqueCities.available ? `${report.stats.uniqueCities.value.count} cities identified` : 'Clustered stops'
      }
    ];

    const colW = (W - 152 - 24) / 2;
    gridStats.forEach((gs, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const gx = 76 + col * (colW + 24);
      const gy = 980 + row * 340;
      drawGlassCard(ctx, gx, gy, colW, 308, 30);
      ctx.textAlign = 'left';
      ctx.font = '800 20px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(gs.lbl, gx + 36, gy + 58);

      fitFont(ctx, gs.val, colW - 72, gs.val === 'Unavailable' ? 36 : 58, 900, 26);
      ctx.fillStyle = gs.val === 'Unavailable' ? '#64748b' : '#ffffff';
      ctx.fillText(gs.val, gx + 36, gy + 158);

      ctx.font = '600 24px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#7dd3fc';
      drawWrappedText(ctx, gs.sub, gx + 36, gy + 220, colW - 72, 32, 2);
    });
    ctx.restore();
  }

  function renderPlaces(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#7c2d12', '#581c87', '#090b10'], p, 'rgba(251, 146, 60, 0.25)');
    drawHeaderAndFooter(ctx, report, '03 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.6, 0, 1));
    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 230, 'FAVOURITE DESTINATIONS', 'rgba(251, 146, 60, 0.2)', '#fdba74', 'rgba(251, 146, 60, 0.45)');

    ctx.font = '900 72px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Your Go-To Spots.', 76, 370);

    // Cities & Countries summary row
    const citiesVal = report.stats.uniqueCities.available ? String(report.stats.uniqueCities.value.count) : 'Unavailable';
    const countriesVal = report.stats.uniqueCountries.available ? String(report.stats.uniqueCountries.value.count) : 'Unavailable';
    const placesVal = report.stats.totalPlacesVisited.available ? String(report.stats.totalPlacesVisited.value) : 'Unavailable';

    const trio = [
      { val: placesVal, lbl: 'UNIQUE PLACES' },
      { val: citiesVal, lbl: 'CITIES' },
      { val: countriesVal, lbl: 'COUNTRIES' }
    ];
    const tw = (W - 152 - 32) / 3;
    trio.forEach((item, i) => {
      const tx = 76 + i * (tw + 16);
      drawGlassCard(ctx, tx, 430, tw, 155, 24);
      ctx.textAlign = 'center';
      ctx.font = item.val === 'Unavailable' ? '800 28px Inter, system-ui, sans-serif' : '900 54px Inter, system-ui, sans-serif';
      ctx.fillStyle = item.val === 'Unavailable' ? '#64748b' : '#ffffff';
      ctx.fillText(item.val, tx + tw / 2, 505);
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fdba74';
      ctx.fillText(item.lbl, tx + tw / 2, 550);
    });

    // Top 5 non-home destinations list
    const topList = (report.places.topNonHomeLocations || []).slice(0, 5);
    ctx.textAlign = 'left';
    if (topList.length === 0) {
      drawGlassCard(ctx, 76, 630, W - 152, 340, 32);
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.fillText('Place visits unavailable in this export', W / 2, 800);
    } else {
      const maxVisits = Math.max(1, topList[0].visitCount);
      topList.forEach((pl, idx) => {
        const itemP = easeOutCubic(clamp((p - idx * 0.08) / 0.45, 0, 1));
        const ry = 626 + idx * 170;
        ctx.save();
        ctx.globalAlpha = itemP;
        drawGlassCard(ctx, 76, ry, W - 152, 146, 26);

        // Rank badge
        ctx.font = '900 44px Inter, system-ui, sans-serif';
        ctx.fillStyle = idx === 0 ? '#facc15' : '#fb923c';
        ctx.fillText(`#${idx + 1}`, 114, ry + 78);

        // Name & city
        ctx.font = '800 32px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        const displayName = pl.name.length > 24 ? pl.name.slice(0, 23) + '…' : pl.name;
        ctx.fillText(displayName, 210, ry + 62);

        ctx.font = '600 22px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#94a3b8';
        const metaTxt = [pl.city, pl.totalHours >= 1 ? `${pl.totalHours}h total` : null].filter(Boolean).join(' • ') || 'Recurring destination';
        ctx.fillText(metaTxt, 210, ry + 102);

        // Visits badge on right
        ctx.textAlign = 'right';
        ctx.font = '900 40px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${pl.visitCount}×`, W - 114, ry + 74);

        // Mini bar
        const bw = (W - 320) * (pl.visitCount / maxVisits) * itemP;
        roundRect(ctx, 210, ry + 122, Math.max(12, bw), 8, 4);
        ctx.fillStyle = idx === 0 ? '#facc15' : '#fb923c';
        ctx.fill();
        ctx.restore();
      });
    }

    // Bottom highlight card: Top Neighbourhood + Longest Stay Spot
    const hood = report.places.mostFrequentNeighbourhood;
    const longestStay = report.places.longestDurationLocation;
    drawGlassCard(ctx, 76, 1500, W - 152, 230, 30);
    ctx.textAlign = 'left';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#fdba74';
    ctx.fillText('MOST TIME SPENT AT ONE SPOT', 118, 1554);
    ctx.font = '800 32px Inter, system-ui, sans-serif';
    ctx.fillStyle = longestStay.available ? '#ffffff' : '#64748b';
    const longestText = longestStay.available ? `${longestStay.value.name} (${longestStay.value.totalHours} hrs)` : 'Unavailable';
    fitFont(ctx, longestText, W - 236, 32, 800, 22);
    ctx.fillText(longestText, 118, 1604);

    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#c084fc';
    ctx.fillText('TOP NEIGHBOURHOOD', 118, 1656);
    const hoodText = hood.available ? `${hood.value.name} (${hood.value.visits} visits)` : 'Unavailable (no street addresses)';
    fitFont(ctx, hoodText, W - 236, 26, 700, 20);
    ctx.fillStyle = hood.available ? '#e2e8f0' : '#64748b';
    ctx.fillText(hoodText, 118, 1696);
    ctx.restore();
  }

  function renderPersonality(ctx, report, p, handle) {
    const pers = report.personality;
    drawGradientBackdrop(ctx, pers.gradient || ['#0ea5e9', '#6366f1', '#0f172a'], p, 'rgba(255, 255, 255, 0.22)');
    drawHeaderAndFooter(ctx, report, '04 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.55, 0, 1));
    ctx.save();
    ctx.globalAlpha = e;
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 250, 'YOUR TRAVEL PERSONALITY', 'rgba(255, 255, 255, 0.18)', '#ffffff', 'rgba(255, 255, 255, 0.45)');

    ctx.font = '900 94px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    const nextY = drawWrappedText(ctx, pers.title, 76, 415, W - 152, 102, 2);

    ctx.font = '700 34px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    const afterTag = drawWrappedText(ctx, pers.tagline, 76, nextY + 26, W - 152, 46, 2);

    drawGlassCard(ctx, 76, afterTag + 44, W - 152, 240, 32);
    ctx.font = '500 30px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    drawWrappedText(ctx, pers.description, 118, afterTag + 104, W - 236, 44, 4);

    // 3 supporting stats
    const statsY = afterTag + 324;
    const stats = pers.supportingStats || [];
    const sw = (W - 152 - 32) / 3;
    stats.forEach((st, i) => {
      const sx = 76 + i * (sw + 16);
      drawGlassCard(ctx, sx, statsY, sw, 180, 26);
      ctx.textAlign = 'center';
      ctx.font = '900 42px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(st.value, sx + sw / 2, statsY + 86);
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fillText(st.label.toUpperCase(), sx + sw / 2, statsY + 136);
    });

    // Transparent top-4 deterministic trait score bars
    const barsY = statsY + 220;
    drawGlassCard(ctx, 76, barsY, W - 152, 340, 32);
    ctx.textAlign = 'left';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillText('PERSONALITY SCORE BREAKDOWN (DETERMINISTIC)', 118, barsY + 52);

    const top4 = (pers.breakdown || []).slice(0, 4);
    top4.forEach((b, idx) => {
      const by = barsY + 102 + idx * 58;
      ctx.font = idx === 0 ? '800 24px Inter, system-ui, sans-serif' : '600 22px Inter, system-ui, sans-serif';
      ctx.fillStyle = idx === 0 ? '#ffffff' : 'rgba(226, 232, 240, 0.75)';
      ctx.fillText(b.title, 118, by);

      ctx.textAlign = 'right';
      ctx.fillText(`${b.score}`, W - 118, by);
      ctx.textAlign = 'left';

      const trackX = 118, trackY = by + 16, trackW = W - 236;
      roundRect(ctx, trackX, trackY, trackW, 10, 5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fill();

      roundRect(ctx, trackX, trackY, Math.max(10, trackW * (b.score / 100) * e), 10, 5);
      ctx.fillStyle = idx === 0 ? '#ffffff' : 'rgba(255, 255, 255, 0.45)';
      ctx.fill();
    });
    ctx.restore();
  }

  function renderActiveMonth(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#064e3b', '#0f172a', '#05080f'], p, 'rgba(52, 211, 153, 0.25)');
    drawHeaderAndFooter(ctx, report, '05 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.6, 0, 1));
    const bestM = report.stats.mostActiveMonth;
    const months = report.monthly || [];

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 235, 'PEAK MONTH', 'rgba(52, 211, 153, 0.2)', '#6ee7b7', 'rgba(52, 211, 153, 0.45)');

    ctx.font = '900 108px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(bestM.available ? bestM.value.name : 'Unavailable', 76, 405);

    ctx.font = '700 36px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#34d399';
    ctx.fillText(
      bestM.available
        ? `${Math.round(bestM.value.distanceKm * e).toLocaleString()} km across ${bestM.value.journeysCount} journeys`
        : 'No monthly travel activity recorded',
      76,
      475
    );

    // 12-Month visual bar chart
    drawGlassCard(ctx, 76, 560, W - 152, 680, 34);
    const chartLeft = 124;
    const chartRight = W - 124;
    const chartBaseY = 1140;
    const maxBarH = 440;
    const maxKm = Math.max(1, ...months.map(m => m.distanceKm));
    const slotW = (chartRight - chartLeft) / 12;

    months.forEach((m, idx) => {
      const isPeak = bestM.available && m.monthIndex === bestM.value.monthIndex;
      const barH = m.distanceKm > 0 ? Math.max(14, (m.distanceKm / maxKm) * maxBarH * e) : 8;
      const bx = chartLeft + idx * slotW + 8;
      const bw = slotW - 16;

      roundRect(ctx, bx, chartBaseY - barH, bw, barH, 10);
      ctx.fillStyle = isPeak ? '#34d399' : (m.hasData ? 'rgba(148, 163, 184, 0.42)' : 'rgba(148, 163, 184, 0.12)');
      if (isPeak) {
        ctx.shadowColor = '#34d399';
        ctx.shadowBlur = 22;
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.textAlign = 'center';
      ctx.font = isPeak ? '900 22px Inter, system-ui, sans-serif' : '700 20px Inter, system-ui, sans-serif';
      ctx.fillStyle = isPeak ? '#6ee7b7' : '#94a3b8';
      ctx.fillText(m.shortName[0], bx + bw / 2, chartBaseY + 42);
    });

    // Peak month highlight box
    if (bestM.available) {
      const mObj = months[bestM.value.monthIndex];
      drawGlassCard(ctx, 76, 1290, W - 152, 420, 34);
      ctx.textAlign = 'left';
      ctx.font = '800 22px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#6ee7b7';
      ctx.fillText(`${mObj.name.toUpperCase()} HIGHLIGHTS`, 120, 1352);

      const rows = [
        `Busiest day: ${mObj.busiestDay ? `${mObj.busiestDay.label} (${Math.round(mObj.busiestDay.distanceKm).toLocaleString()} km)` : 'Unavailable'}`,
        `Places visited: ${mObj.placesCount} unique stops across ${mObj.activeDays} active days`,
        `Longest single leg: ${mObj.longestJourney ? `${Math.round(mObj.longestJourney.distKm).toLocaleString()} km (${mObj.longestJourney.modeLabel})` : 'Unavailable'}`
      ];
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#e2e8f0';
      rows.forEach((r, idx) => {
        drawWrappedText(ctx, r, 120, 1418 + idx * 72, W - 240, 36, 2);
      });

      if (mObj.observation) {
        ctx.font = '700 26px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#a7f3d0';
        drawWrappedText(ctx, `“${mObj.observation}”`, 120, 1642, W - 240, 34, 2);
      }
    }
    ctx.restore();
  }

  function renderLongestJourney(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#312e81', '#0f172a', '#090b10'], p, 'rgba(251, 146, 60, 0.25)');
    drawHeaderAndFooter(ctx, report, '06 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.65, 0, 1));
    const lj = report.stats.longestJourney;
    const away = report.stats.longestStayAwayFromHome;

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 230, 'LONGEST JOURNEY', 'rgba(251, 146, 60, 0.2)', '#fdba74', 'rgba(251, 146, 60, 0.45)');

    if (!lj.available) {
      ctx.font = '900 72px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Unavailable', 76, 420);
      ctx.restore();
      return;
    }

    const v = lj.value;
    const distLabel = `${Math.round(v.distKm * e).toLocaleString()} km`;
    fitFont(ctx, distLabel, W - 152, 120, 900, 68);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(distLabel, 72, 410);

    const routeLabel = v.fromCity && v.toCity && v.fromCity !== v.toCity
      ? `${v.fromCity} → ${v.toCity}`
      : `${v.modeLabel} • ${v.dateLabel}`;
    ctx.font = '800 42px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#fb923c';
    const afterRouteY = drawWrappedText(ctx, routeLabel, 76, 488, W - 152, 50, 2);

    ctx.font = '600 26px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    const metaY = afterRouteY + 14;
    ctx.fillText(`${v.dateLabel} • ${v.modeLabel} • ${formatDuration(v.durationMs)}`, 76, metaY);

    // Animated route map of the longest single journey
    const mapTopY = Math.max(610, metaY + 38);
    drawMiniRouteMap(
      ctx,
      [{ isFlight: v.isFlight, pts: v.pts }],
      { x: 76, y: mapTopY, w: W - 152, h: 1350 - mapTopY },
      p,
      v.isFlight ? '#fb923c' : '#22d3ee',
      true
    );

    // Longest continuous stay away from home card
    drawGlassCard(ctx, 76, 1400, W - 152, 320, 32);
    ctx.textAlign = 'left';
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#a5b4fc';
    ctx.fillText('LONGEST CONTINUOUS STAY AWAY FROM HOME', 120, 1462);

    if (away.available) {
      ctx.font = '900 76px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${away.value.days} days`, 120, 1554);

      ctx.font = '600 26px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      const destStr = away.value.destinations.length
        ? `Destinations: ${away.value.destinations.join(', ')}`
        : `${away.value.startDateKey} to ${away.value.endDateKey}`;
      drawWrappedText(ctx, destStr, 120, 1618, W - 240, 36, 2);
    } else {
      ctx.font = '800 40px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Unavailable', 120, 1545);
      ctx.font = '600 24px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      drawWrappedText(ctx, away.reason || 'No multi-day stay away from home recorded', 120, 1605, W - 240, 34, 2);
    }
    ctx.restore();
  }

  function renderHabits(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#3b0764', '#0f172a', '#06080f'], p, 'rgba(167, 139, 250, 0.25)');
    drawHeaderAndFooter(ctx, report, '07 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.6, 0, 1));
    const ls = report.lifestyle;

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 230, 'HABITS & ROUTINE', 'rgba(167, 139, 250, 0.22)', '#ddd6fe', 'rgba(167, 139, 250, 0.45)');

    ctx.font = '900 70px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Your Travel Rhythm.', 76, 368);

    // Leave Home / Return Home / Peak Time / Commute 2x2
    const cards = [
      { lbl: 'TYPICAL DEPARTURE', val: ls.typicalLeaveHome.available ? ls.typicalLeaveHome.value.formatted : 'Unavailable', sub: ls.typicalLeaveHome.available ? 'Leaving home' : 'Needs 5+ home days' },
      { lbl: 'TYPICAL RETURN', val: ls.typicalReturnHome.available ? ls.typicalReturnHome.value.formatted : 'Unavailable', sub: ls.typicalReturnHome.available ? 'Back at base' : 'Needs 5+ home days' },
      { lbl: 'PEAK TIME OF DAY', val: report.stats.mostActiveTimeOfDay.available ? report.stats.mostActiveTimeOfDay.value.label : 'Unavailable', sub: report.stats.mostActiveTimeOfDay.available ? report.stats.mostActiveTimeOfDay.value.range : 'Timestamps unavailable' },
      { lbl: 'TOP TRAVEL MODE', val: report.stats.topTransportMode.available ? report.stats.topTransportMode.value.label : 'Unavailable', sub: report.stats.topTransportMode.available ? `${report.stats.topTransportMode.value.sharePct}% of journeys` : 'Raw GPS export' }
    ];

    const cw = (W - 152 - 24) / 2;
    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = 76 + col * (cw + 24);
      const cy = 430 + row * 240;
      drawGlassCard(ctx, cx, cy, cw, 212, 28);
      ctx.font = '800 19px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#c4b5fd';
      ctx.fillText(c.lbl, cx + 32, cy + 52);

      fitFont(ctx, c.val, cw - 64, c.val === 'Unavailable' ? 32 : 44, 900, 24);
      ctx.fillStyle = c.val === 'Unavailable' ? '#64748b' : '#ffffff';
      ctx.fillText(c.val, cx + 32, cy + 122);

      ctx.font = '600 22px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(c.sub, cx + 32, cy + 170);
    });

    // Weekly movement bar chart (Sun..Sat)
    drawGlassCard(ctx, 76, 940, W - 152, 460, 32);
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#c4b5fd';
    ctx.fillText('WEEKLY MOVEMENT PATTERN', 118, 998);

    const wp = ls.weekdayProfile || [];
    const maxJ = Math.max(1, ...wp.map(d => d.journeys));
    const slotW = (W - 240) / 7;
    const baseY = 1320;
    const maxH = 220;

    wp.forEach((d, idx) => {
      const isTop = report.stats.mostActiveWeekday.available && d.dayIndex === report.stats.mostActiveWeekday.value.dayIndex;
      const isWknd = d.dayIndex === 0 || d.dayIndex === 6;
      const bh = d.journeys > 0 ? Math.max(14, (d.journeys / maxJ) * maxH * e) : 8;
      const bx = 120 + idx * slotW + 14;
      const bw = slotW - 28;

      roundRect(ctx, bx, baseY - bh, bw, bh, 12);
      ctx.fillStyle = isTop ? '#22d3ee' : (isWknd ? '#a78bfa' : 'rgba(148, 163, 184, 0.42)');
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.font = '800 22px Inter, system-ui, sans-serif';
      ctx.fillStyle = isTop ? '#67e8f9' : '#cbd5e1';
      ctx.fillText(d.shortName, bx + bw / 2, baseY + 42);
    });

    // Commute + Routine shift footer card
    drawGlassCard(ctx, 76, 1440, W - 152, 290, 30);
    ctx.textAlign = 'left';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#67e8f9';
    ctx.fillText('RECURRING WEEKDAY COMMUTE', 118, 1496);
    ctx.font = '800 34px Inter, system-ui, sans-serif';
    ctx.fillStyle = ls.avgCommuteDuration.available ? '#ffffff' : '#64748b';
    ctx.fillText(
      ls.avgCommuteDuration.available
        ? `~${ls.avgCommuteDuration.value.minutes} min average (${ls.avgCommuteDuration.value.sampleTrips} trips)`
        : 'Unavailable',
      118,
      1548
    );

    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#c4b5fd';
    ctx.fillText('YEAR-OVER-YEAR SHIFT (H1 vs H2)', 118, 1612);
    ctx.font = '600 26px Inter, system-ui, sans-serif';
    ctx.fillStyle = ls.routineShift.available ? '#e2e8f0' : '#64748b';
    let shiftText = 'Unavailable (requires data across both halves of the year)';
    if (ls.routineShift.available) {
      const rs = ls.routineShift.value;
      shiftText = rs.cityChanged
        ? `Primary hub shifted from ${rs.topH1City} to ${rs.topH2City} (${rs.kmChangePct >= 0 ? '+' : ''}${rs.kmChangePct}% km/mo)`
        : `${rs.kmChangePct >= 0 ? '+' : ''}${rs.kmChangePct}% monthly distance in H2 (${rs.h1KmPerMonth} → ${rs.h2KmPerMonth} km/mo)`;
    }
    drawWrappedText(ctx, shiftText, 118, 1656, W - 236, 34, 2);
    ctx.restore();
  }

  function renderInsights(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#881337', '#4c1d95', '#090b10'], p, 'rgba(244, 114, 182, 0.25)');
    drawHeaderAndFooter(ctx, report, '08 / 10', handle);

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 230, 'SURPRISING STATS', 'rgba(244, 114, 182, 0.22)', '#fbcfe8', 'rgba(244, 114, 182, 0.5)');

    ctx.font = '900 70px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Wait, Really?', 76, 368);

    const list = (report.insights && report.insights.featured ? report.insights.featured : []).slice(0, 3);
    if (!list.length) {
      drawGlassCard(ctx, 76, 480, W - 152, 420, 34);
      ctx.textAlign = 'center';
      ctx.font = '700 34px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      drawWrappedText(
        ctx,
        'Your timeline is keeping its secrets — not enough data points yet for quirky patterns without guessing.',
        W / 2,
        640,
        W - 260,
        48,
        3
      );
      ctx.restore();
      return;
    }

    list.forEach((ins, idx) => {
      const cardP = easeOutCubic(clamp((p - idx * 0.12) / 0.48, 0, 1));
      const cy = 440 + idx * 425;
      ctx.save();
      ctx.globalAlpha = cardP;
      ctx.translate(0, (1 - cardP) * 32);

      drawGlassCard(ctx, 76, cy, W - 152, 385, 34);
      drawPill(ctx, 118, cy + 40, ins.tag, 'rgba(244, 114, 182, 0.2)', '#f9a8d4', 'rgba(244, 114, 182, 0.4)');

      // Stat badge top-right
      ctx.textAlign = 'right';
      ctx.font = '900 50px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fbcfe8';
      ctx.fillText(ins.statValue, W - 118, cy + 84);

      ctx.textAlign = 'left';
      ctx.font = '800 38px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      const afterH = drawWrappedText(ctx, ins.headline, 118, cy + 162, W - 236, 48, 2);

      ctx.font = '500 26px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      drawWrappedText(ctx, ins.detail, 118, afterH + 22, W - 236, 36, 3);
      ctx.restore();
    });
    ctx.restore();
  }

  function renderDiscoveries(ctx, report, p, handle) {
    drawGradientBackdrop(ctx, ['#78350f', '#701a75', '#090b10'], p, 'rgba(250, 204, 21, 0.24)');
    drawHeaderAndFooter(ctx, report, '09 / 10', handle);

    const e = easeOutCubic(clamp(p / 0.6, 0, 1));
    const disc = report.places.newPlacesDiscovered;
    const oneTime = report.places.oneTimePlacesCount || 0;
    const cities = report.stats.uniqueCities;

    ctx.save();
    ctx.textAlign = 'left';
    drawPill(ctx, 76, 230, 'BIGGEST DISCOVERIES', 'rgba(250, 204, 21, 0.2)', '#fde047', 'rgba(250, 204, 21, 0.45)');

    ctx.font = '900 72px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('Fresh Territory.', 76, 370);

    // Big discovery metric card
    drawGlassCard(ctx, 76, 440, W - 152, 340, 34);
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText('NEW PLACES DISCOVERED THIS YEAR', 120, 505);

    if (disc.available) {
      ctx.font = '900 118px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${Math.round(disc.value.count * e)}`, 116, 636);
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fef08a';
      ctx.fillText(`${disc.value.sharePct}% of your non-home spots were brand new`, 120, 712);
    } else {
      ctx.font = '800 46px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Unavailable', 120, 600);
      ctx.font = '600 26px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      drawWrappedText(ctx, 'Upload a multi-year export to compare against previous years.', 120, 666, W - 240, 36, 2);
    }

    // One-time stops card
    drawGlassCard(ctx, 76, 820, W - 152, 260, 32);
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#f9a8d4';
    ctx.fillText('PLACES VISITED ONLY ONCE', 120, 882);
    ctx.font = '900 84px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(`${Math.round(oneTime * e)}`, 116, 984);
    ctx.font = '600 26px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText('One-time stops you sampled along the way', 120, 1038);

    // Cities & Highlights tags card
    drawGlassCard(ctx, 76, 1120, W - 152, 600, 34);
    ctx.font = '800 22px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#fde047';
    ctx.fillText(cities.available ? `CITIES ON YOUR ${report.meta.yearLabel} MAP` : 'NOTABLE STOPS', 120, 1182);

    const tagList = cities.available
      ? cities.value.list.slice(0, 12)
      : (report.places.topNonHomeLocations || []).slice(0, 8).map(pl => pl.name);

    if (!tagList.length) {
      ctx.font = '600 28px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('No named cities or stops available in this export', 120, 1270);
    } else {
      let curX = 120;
      let curY = 1235;
      tagList.forEach(tag => {
        ctx.font = '800 24px Inter, system-ui, sans-serif';
        const pillW = ctx.measureText(tag).width + 44;
        if (curX + pillW > W - 110) {
          curX = 120;
          curY += 68;
        }
        if (curY < 1650) {
          drawPill(ctx, curX, curY, tag, 'rgba(255, 255, 255, 0.12)', '#ffffff', 'rgba(250, 204, 21, 0.35)');
          curX += pillW + 14;
        }
      });
    }
    ctx.restore();
  }

  function renderSummary(ctx, report, p, handle) {
    const pers = report.personality;
    drawGradientBackdrop(ctx, ['#082f49', '#1e1b4b', '#05070e'], p, 'rgba(34, 211, 238, 0.25)');
    drawHeaderAndFooter(ctx, report, 'SUMMARY', handle);

    const e = easeOutCubic(clamp(p / 0.55, 0, 1));
    ctx.save();
    ctx.textAlign = 'left';

    const summaryTitle = `${report.meta.yearLabel} Wrapped`;
    fitFont(ctx, summaryTitle, W - 152, 84, 900, 46);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(summaryTitle, 76, 265);

    drawPill(ctx, 76, 292, `★  ${pers.title.toUpperCase()}`, 'rgba(34, 211, 238, 0.22)', '#67e8f9', 'rgba(34, 211, 238, 0.5)');

    // Compact signature route map
    drawMiniRouteMap(ctx, report.mapRoutes, { x: 76, y: 375, w: W - 152, h: 490 }, p, '#22d3ee', false);

    // 6-cell summary poster grid
    const km = Math.round((report.stats.totalDistanceKm.value || 0) * e);
    const cells = [
      { lbl: 'DISTANCE', val: `${km.toLocaleString()} km`, col: '#22d3ee' },
      { lbl: 'JOURNEYS', val: `${(report.stats.totalJourneys.value || 0).toLocaleString()}`, col: '#4ade80' },
      { lbl: 'PLACES', val: report.stats.totalPlacesVisited.available ? `${report.stats.totalPlacesVisited.value}` : 'N/A', col: '#fb923c' },
      { lbl: 'TOP MONTH', val: report.stats.mostActiveMonth.available ? report.stats.mostActiveMonth.value.shortName : 'N/A', col: '#facc15' },
      { lbl: 'TOP MODE', val: report.stats.topTransportMode.available ? report.stats.topTransportMode.value.label : 'N/A', col: '#c084fc' },
      { lbl: 'LONGEST LEG', val: report.stats.longestJourney.available ? `${Math.round(report.stats.longestJourney.value.distKm).toLocaleString()} km` : 'N/A', col: '#f472b6' }
    ];

    const cw = (W - 152 - 32) / 3;
    cells.forEach((c, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = 76 + col * (cw + 16);
      const cy = 905 + row * 195;
      drawGlassCard(ctx, cx, cy, cw, 172, 26);
      ctx.textAlign = 'center';
      fitFont(ctx, c.val, cw - 32, 40, 900, 22);
      ctx.fillStyle = c.val === 'N/A' ? '#64748b' : c.col;
      ctx.fillText(c.val, cx + cw / 2, cy + 84);
      ctx.font = '700 18px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(c.lbl, cx + cw / 2, cy + 132);
    });

    // Top 3 destinations + 1 standout insight
    drawGlassCard(ctx, 76, 1315, W - 152, 415, 34);
    ctx.textAlign = 'left';
    ctx.font = '800 20px Inter, system-ui, sans-serif';
    ctx.fillStyle = '#67e8f9';
    ctx.fillText('TOP DESTINATIONS', 118, 1372);

    const top3 = (report.places.topNonHomeLocations || []).slice(0, 3);
    if (top3.length) {
      top3.forEach((pl, i) => {
        const py = 1424 + i * 54;
        ctx.font = '800 28px Inter, system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        const nm = pl.name.length > 26 ? pl.name.slice(0, 25) + '…' : pl.name;
        ctx.fillText(`${i + 1}.  ${nm}`, 118, py);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(`${pl.visitCount}×`, W - 118, py);
        ctx.textAlign = 'left';
      });
    } else {
      ctx.font = '600 26px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.fillText('Destination details unavailable', 118, 1445);
    }

    const topInsight = report.insights && report.insights.featured && report.insights.featured[0];
    if (topInsight) {
      ctx.font = '700 25px Inter, system-ui, sans-serif';
      ctx.fillStyle = '#fde68a';
      drawWrappedText(ctx, `✦ ${topInsight.headline}`, 118, 1620, W - 236, 36, 2);
    }
    ctx.restore();
  }

  const RENDERERS = {
    intro: renderIntro,
    distance: renderDistance,
    places: renderPlaces,
    personality: renderPersonality,
    month: renderActiveMonth,
    longest: renderLongestJourney,
    habits: renderHabits,
    insights: renderInsights,
    discoveries: renderDiscoveries,
    summary: renderSummary
  };

  /**
   * Render a single Travel Wrapped slide (0..9) onto a 1080x1920 2D canvas context.
   */
  function renderSlide(ctx, report, slideIndex, progress = 1, options = {}) {
    const idx = clamp(slideIndex, 0, SLIDE_DEFS.length - 1);
    const def = SLIDE_DEFS[idx];
    const fn = RENDERERS[def.id] || renderIntro;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    fn(ctx, report, clamp(progress, 0, 1), options.customHandle || '');
    ctx.restore();
  }

  /**
   * Render a continuous frame of the complete Travel Wrapped video at time tSec.
   */
  function getTotalVideoDuration() {
    return SLIDE_DEFS.reduce((acc, s) => acc + s.durationSec, 0);
  }

  function renderVideoFrame(ctx, report, tSec, options = {}) {
    let cursor = 0;
    let activeIdx = SLIDE_DEFS.length - 1;
    let localT = 0;
    for (let i = 0; i < SLIDE_DEFS.length; i++) {
      const end = cursor + SLIDE_DEFS[i].durationSec;
      if (tSec < end || i === SLIDE_DEFS.length - 1) {
        activeIdx = i;
        localT = Math.max(0, tSec - cursor);
        break;
      }
      cursor = end;
    }

    const dur = SLIDE_DEFS[activeIdx].durationSec;
    const prog = clamp(localT / Math.max(0.01, dur), 0, 1);

    // Subtle fade-in at slide start and fade-out at slide end for smooth story transitions
    renderSlide(ctx, report, activeIdx, prog, options);

    const fadeDur = 0.25;
    let fadeAlpha = 0;
    if (localT < fadeDur && activeIdx > 0) {
      fadeAlpha = (1 - localT / fadeDur) * 0.55;
    } else if (dur - localT < fadeDur && activeIdx < SLIDE_DEFS.length - 1) {
      fadeAlpha = (1 - (dur - localT) / fadeDur) * 0.55;
    }
    if (fadeAlpha > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(5, 8, 16, ${fadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // Subtle top story progress bars baked into exported video
    const barGap = 10;
    const totalW = W - 152;
    const barW = (totalW - barGap * (SLIDE_DEFS.length - 1)) / SLIDE_DEFS.length;
    ctx.save();
    for (let i = 0; i < SLIDE_DEFS.length; i++) {
      const bx = 76 + i * (barW + barGap);
      roundRect(ctx, bx, 64, barW, 8, 4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fill();
      const fill = i < activeIdx ? 1 : (i === activeIdx ? prog : 0);
      if (fill > 0) {
        roundRect(ctx, bx, 64, Math.max(6, barW * fill), 8, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
    ctx.restore();

    return { activeIdx, prog };
  }

  return {
    WIDTH: W,
    HEIGHT: H,
    SLIDE_DEFS,
    getTotalVideoDuration,
    renderSlide,
    renderVideoFrame
  };
});
