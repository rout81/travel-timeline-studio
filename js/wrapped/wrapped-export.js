/**
 * Travel Wrapped — Share & Export Module (PNG Cards, Web Share, 9:16 1080x1920 Video)
 * 100% Client-Side • Reuses Browser Canvas + MediaRecorder • Zero Server Rendering
 */
(function (root, factory) {
  const api = factory(root.TravelWrappedCanvas);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.TravelWrappedExport = api;
  }
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this), function (WrappedCanvas) {
  'use strict';

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function renderSlideToBlob(report, slideIndex, options = {}) {
    return new Promise((resolve, reject) => {
      const offscreen = document.createElement('canvas');
      offscreen.width = WrappedCanvas.WIDTH;
      offscreen.height = WrappedCanvas.HEIGHT;
      const ctx = offscreen.getContext('2d', { alpha: false });
      WrappedCanvas.renderSlide(ctx, report, slideIndex, 1.0, options);
      offscreen.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode card image'));
      }, 'image/png');
    });
  }

  async function downloadCardImage(report, slideIndex, options = {}) {
    const def = WrappedCanvas.SLIDE_DEFS[slideIndex] || WrappedCanvas.SLIDE_DEFS[0];
    const blob = await renderSlideToBlob(report, slideIndex, options);
    const safeYear = String(report.meta.yearLabel || 'year').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    triggerDownload(blob, `travel-wrapped-${safeYear}-${def.id}.png`);
    return true;
  }

  async function shareSummaryCard(report, options = {}) {
    const summaryIdx = WrappedCanvas.SLIDE_DEFS.length - 1;
    const blob = await renderSlideToBlob(report, summaryIdx, options);
    const safeYear = String(report.meta.yearLabel || 'year').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    const filename = `travel-wrapped-${safeYear}-summary.png`;
    const km = Math.round(report.stats.totalDistanceKm.value || 0).toLocaleString();
    const text = `My ${report.meta.yearLabel} Travel Wrapped: ${km} km • ${report.personality.title} — made locally at travel.satyaranjan.me`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof File === 'function') {
      const file = new File([blob], filename, { type: 'image/png' });
      const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
      if (canShareFiles) {
        try {
          await navigator.share({
            title: `${report.meta.yearLabel} Travel Wrapped`,
            text,
            files: [file]
          });
          return { shared: true, method: 'web_share' };
        } catch (err) {
          if (err && err.name === 'AbortError') return { shared: false, cancelled: true };
        }
      }
    }

    // Fallback: download summary card + copy caption to clipboard if allowed
    triggerDownload(blob, filename);
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); } catch (_) {}
    }
    return { shared: true, method: 'download' };
  }

  /**
   * Export the complete 10-card Travel Wrapped story as a 9:16 1080x1920 @ 30fps video
   * entirely client-side using MediaRecorder.
   */
  function exportWrappedVideo(report, options = {}) {
    const onProgress = options.onProgress || (() => {});
    const onComplete = options.onComplete || (() => {});
    const onError = options.onError || (() => {});

    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    const mimeType = mimeCandidates.find(m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';
    if (!mimeType) {
      onError(new Error('Your browser does not support MediaRecorder video capture.'));
      return { cancel() {} };
    }

    const recCanvas = document.createElement('canvas');
    recCanvas.width = WrappedCanvas.WIDTH;
    recCanvas.height = WrappedCanvas.HEIGHT;
    const ctx = recCanvas.getContext('2d', { alpha: false });

    const totalDur = WrappedCanvas.getTotalVideoDuration();
    let cancelled = false;
    let rafId = 0;

    try {
      const stream = recCanvas.captureStream(30);
      const chunks = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8000000 });

      recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        if (cancelled) return;
        const blob = new Blob(chunks, { type: mimeType });
        const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
        const safeYear = String(report.meta.yearLabel || 'year').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
        triggerDownload(blob, `travel-wrapped-${safeYear}.${ext}`);
        onComplete({ ext, durationSec: totalDur });
      };

      recorder.start(250);
      const startMs = performance.now();

      const step = now => {
        if (cancelled) return;
        const elapsed = (now - startMs) / 1000;
        const t = Math.min(elapsed, totalDur);
        const { activeIdx } = WrappedCanvas.renderVideoFrame(ctx, report, t, options);
        const slideTitle = WrappedCanvas.SLIDE_DEFS[activeIdx]?.title || '';
        onProgress({ pct: Math.min(100, Math.round((t / totalDur) * 100)), slideTitle, elapsed: t, totalDur });

        if (elapsed >= totalDur) {
          if (recorder.state === 'recording') recorder.stop();
          return;
        }
        rafId = requestAnimationFrame(step);
      };

      WrappedCanvas.renderVideoFrame(ctx, report, 0, options);
      rafId = requestAnimationFrame(step);

      return {
        cancel() {
          cancelled = true;
          if (rafId) cancelAnimationFrame(rafId);
          if (recorder.state === 'recording') recorder.stop();
        }
      };
    } catch (err) {
      onError(err);
      return { cancel() {} };
    }
  }

  return {
    downloadCardImage,
    shareSummaryCard,
    exportWrappedVideo
  };
});
