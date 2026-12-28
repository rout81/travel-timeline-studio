/**
 * Travel Wrapped — Full-Screen Mobile-First Storytelling UI & Worker Coordinator
 * Swipe/Tap/Keyboard Navigation • Interactive Monthly Recap • PNG/Share/9:16 Video Export
 * 100% Client-Side • Graceful Web Worker + Main-Thread Fallback
 */
(function (root) {
  'use strict';

  const WrappedCanvas = root.TravelWrappedCanvas;
  const WrappedExport = root.TravelWrappedExport;

  const appState = {
    isOpen: false,
    isLoading: false,
    rawJson: null,
    normalizedFallback: null,
    availableYears: [],
    selectedYear: 'ALL',
    glitchFilter: true,
    customHandle: '',
    report: null,

    slideIdx: 0,
    slideElapsed: 0,
    playing: true,
    lastFrameMs: 0,
    rafId: 0,

    monthlyDrawerOpen: false,
    selectedMonthIdx: 0,
    exportJob: null,

    worker: null,
    workerFailed: false,
    reqCounter: 0,
    pendingReqs: new Map(),

    onToast: msg => console.log('[TravelWrapped]', msg)
  };

  let dom = null;

  // --------------------------------------------------------------------------
  // 1. WEB WORKER BRIDGE (WITH AUTOMATIC FILE:// FALLBACK)
  // --------------------------------------------------------------------------
  function ensureWorker() {
    if (appState.workerFailed || typeof Worker === 'undefined') return null;
    if (appState.worker) return appState.worker;
    try {
      const w = new Worker('js/wrapped/wrapped-worker.js');
      w.onmessage = e => {
        const { id, ok, report, meta, error } = e.data || {};
        const pending = appState.pendingReqs.get(id);
        if (!pending) return;
        appState.pendingReqs.delete(id);
        if (ok) pending.resolve({ report, meta });
        else pending.reject(new Error(error || 'Wrapped analysis failed'));
      };
      w.onerror = () => {
        appState.workerFailed = true;
        appState.worker = null;
        for (const [, pending] of appState.pendingReqs) {
          pending.reject(new Error('WORKER_FALLBACK'));
        }
        appState.pendingReqs.clear();
      };
      appState.worker = w;
      return w;
    } catch (_) {
      appState.workerFailed = true;
      return null;
    }
  }

  function runInWorker(payload) {
    return new Promise((resolve, reject) => {
      const w = ensureWorker();
      if (!w) return reject(new Error('WORKER_FALLBACK'));
      const id = ++appState.reqCounter;
      appState.pendingReqs.set(id, { resolve, reject });
      w.postMessage({ id, ...payload });
    });
  }

  let fallbackScriptsPromise = null;
  function loadFallbackScript(src) {
    return new Promise((resolve, reject) => {
      if (document.querySelector(`script[src="${src}"]`)) { resolve(); return; }
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.body.appendChild(s);
    });
  }

  function ensureMainThreadEngines() {
    if (root.TravelWrappedNormalizer && root.TravelWrappedAnalytics && root.TravelWrappedInsights) {
      return Promise.resolve();
    }
    if (!fallbackScriptsPromise) {
      fallbackScriptsPromise = loadFallbackScript('js/wrapped/timeline-normalizer.js')
        .then(() => loadFallbackScript('js/wrapped/wrapped-analytics.js'))
        .then(() => loadFallbackScript('js/wrapped/wrapped-insights.js'));
    }
    return fallbackScriptsPromise;
  }

  function runOnMainThread(type, payload) {
    return ensureMainThreadEngines().then(() => new Promise((resolve, reject) => {
      setTimeout(() => {
        try {
          if (type === 'PARSE_AND_ANALYZE') {
            appState.normalizedFallback = root.TravelWrappedNormalizer.normalizeTimeline(payload.json, {
              glitchFilter: payload.glitchFilter !== false
            });
          }
          if (!appState.normalizedFallback) {
            throw new Error('No timeline data available');
          }
          const report = root.TravelWrappedAnalytics.analyzeTimeline(
            appState.normalizedFallback,
            payload.selectedYear || 'ALL'
          );
          report.insights = root.TravelWrappedInsights.generateInsights(report);
          resolve({ report, meta: appState.normalizedFallback.meta });
        } catch (err) {
          reject(err);
        }
      }, 15);
    }));
  }

  async function computeReport(forceReparse) {
    if (!appState.rawJson) return null;
    appState.isLoading = true;
    syncLoadingState();

    const type = forceReparse ? 'PARSE_AND_ANALYZE' : 'ANALYZE_YEAR';
    const payload = {
      json: forceReparse ? appState.rawJson : undefined,
      selectedYear: appState.selectedYear,
      glitchFilter: appState.glitchFilter
    };

    try {
      let result;
      try {
        result = await runInWorker({ type, ...payload });
      } catch (err) {
        if (err && err.message === 'WORKER_FALLBACK') {
          result = await runOnMainThread(forceReparse ? 'PARSE_AND_ANALYZE' : 'ANALYZE_YEAR', {
            json: appState.rawJson,
            selectedYear: appState.selectedYear,
            glitchFilter: appState.glitchFilter
          });
        } else {
          // If worker lacked cached data (e.g. reopened), fall back to full parse
          result = await runOnMainThread('PARSE_AND_ANALYZE', {
            json: appState.rawJson,
            selectedYear: appState.selectedYear,
            glitchFilter: appState.glitchFilter
          });
        }
      }

      appState.report = result.report;
      if (result.meta && Array.isArray(result.meta.availableYears)) {
        appState.availableYears = result.meta.availableYears;
      }
      // Pick most active month as default in the interactive Monthly Recap drawer
      if (appState.report.stats.mostActiveMonth.available) {
        appState.selectedMonthIdx = appState.report.stats.mostActiveMonth.value.monthIndex;
      } else {
        appState.selectedMonthIdx = 0;
      }
      appState.isLoading = false;
      syncLoadingState();
      syncYearSelect();
      renderMonthlyExplorer();
      renderCurrentSlideFrame();
      return appState.report;
    } catch (err) {
      appState.isLoading = false;
      syncLoadingState();
      appState.onToast(`Travel Wrapped error: ${err?.message || 'Unable to compute recap'}`, 'error');
      return null;
    }
  }

  // --------------------------------------------------------------------------
  // 2. MODAL DOM CONSTRUCTION
  // --------------------------------------------------------------------------
  function ensureDOM() {
    if (dom) return dom;

    const modal = document.createElement('div');
    modal.id = 'travelWrappedModal';
    modal.className = 'hidden fixed inset-0 z-50 bg-[#05070e]/95 backdrop-blur-md flex flex-col items-center justify-between p-2 sm:p-4 select-none overflow-hidden';
    modal.innerHTML = `
      <!-- Top Bar: Story Progress + Controls -->
      <div class="w-full max-w-[460px] flex flex-col gap-2 z-20 shrink-0">
        <div id="twProgressTrack" class="grid grid-cols-10 gap-1.5 px-1"></div>
        <div class="flex items-center justify-between gap-2 px-1">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="inline-block w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee]"></span>
            <span class="text-[11px] font-extrabold tracking-wider uppercase text-white truncate">Travel Wrapped</span>
            <select id="twYearSelect" title="Switch Wrapped Year" class="ml-1 bg-slate-900/90 border border-slate-700 rounded-md px-2 py-0.5 text-[11px] font-bold text-cyan-300 focus:outline-none focus:border-cyan-400"></select>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button id="twBtnMonthly" type="button" title="Interactive Monthly Recap" class="px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-emerald-300 transition">
              Months
            </button>
            <button id="twBtnPlayPause" type="button" title="Play / Pause Story (Space)" class="p-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-slate-200 transition">
              <svg id="twIconPlay" class="w-3.5 h-3.5 hidden" fill="currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
              <svg id="twIconPause" class="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
            </button>
            <button id="twBtnClose" type="button" title="Close Travel Wrapped (Esc)" class="p-1.5 rounded-lg bg-slate-800/90 hover:bg-red-900/70 border border-slate-700 text-slate-200 hover:text-white transition">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
            </button>
          </div>
        </div>
      </div>

      <!-- Center 9:16 Story Stage -->
      <div class="relative flex-1 min-h-0 w-full flex items-center justify-center my-2">
        <button id="twNavPrev" type="button" title="Previous Story (Left Arrow)" class="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-slate-200 mr-4 transition shrink-0">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 19l-7-7 7-7"/></svg>
        </button>

        <div id="twStageBox" class="relative h-full max-h-[78vh] aspect-[9/16] max-w-full rounded-2xl overflow-hidden shadow-[0_25px_90px_rgba(0,0,0,0.9)] ring-1 ring-white/15 bg-[#070a12]">
          <canvas id="twStoryCanvas" width="1080" height="1920" class="w-full h-full block"></canvas>

          <!-- Loading Overlay -->
          <div id="twLoadingOverlay" class="hidden absolute inset-0 z-30 bg-[#070a12]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
            <svg class="w-8 h-8 text-cyan-400 animate-spin" fill="none" viewBox="0 0 24 24">
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
            </svg>
            <div class="text-sm font-extrabold text-white">Crafting Your Travel Wrapped...</div>
            <div class="text-xs text-slate-400">Clustering places, scoring personality &amp; building insights locally</div>
          </div>

          <!-- Interactive Monthly Recap Drawer Overlay -->
          <div id="twMonthlyDrawer" class="hidden absolute inset-0 z-20 bg-[#090d18]/96 backdrop-blur-md flex flex-col p-4 overflow-y-auto">
            <div class="flex items-center justify-between mb-3">
              <div>
                <div class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300">Interactive Breakdown</div>
                <h3 class="text-base font-extrabold text-white">Month-by-Month Recap</h3>
              </div>
              <button id="twCloseMonthly" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 border border-slate-700">Back to Story</button>
            </div>
            <div id="twMonthBars" class="grid grid-cols-12 gap-1 items-end h-28 bg-slate-900/80 border border-slate-800 rounded-xl p-2.5 mb-3"></div>
            <div id="twMonthDetail" class="flex-1 space-y-2.5 text-left"></div>
          </div>

          <!-- Export Progress Pill -->
          <div id="twExportOverlay" class="hidden absolute inset-x-3 bottom-3 z-30 rounded-xl bg-slate-950/95 border border-cyan-500/50 p-3 shadow-2xl">
            <div class="flex items-center justify-between text-[11px] font-bold mb-1.5">
              <span id="twExportStatus" class="text-cyan-300 truncate">Recording Travel Wrapped Video...</span>
              <div class="flex items-center gap-2 shrink-0">
                <span id="twExportPct" class="font-mono text-white">0%</span>
                <button id="twCancelExport" type="button" class="text-[10px] px-2 py-0.5 rounded bg-red-900/70 hover:bg-red-800 text-red-200">Cancel</button>
              </div>
            </div>
            <div class="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div id="twExportBar" class="h-full bg-gradient-to-r from-cyan-400 via-sky-400 to-fuchsia-400 transition-all" style="width: 0%"></div>
            </div>
          </div>
        </div>

        <button id="twNavNext" type="button" title="Next Story (Right Arrow)" class="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-slate-700 text-slate-200 ml-4 transition shrink-0">
          <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2.4" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/></svg>
        </button>
      </div>

      <!-- Bottom Action Bar: Download PNG, Share Summary, Export 9:16 Video -->
      <div class="w-full max-w-[460px] flex flex-wrap items-center justify-between gap-2 px-1 z-20 shrink-0">
        <button id="twBtnDownloadPng" type="button" class="flex-1 min-w-[115px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-[11px] whitespace-nowrap transition flex items-center justify-center gap-1.5">
          <svg class="w-3.5 h-3.5 text-cyan-300 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"/></svg>
          <span>Save Card PNG</span>
        </button>
        <button id="twBtnShare" type="button" class="flex-1 min-w-[115px] py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-bold text-[11px] whitespace-nowrap transition flex items-center justify-center gap-1.5">
          <svg class="w-3.5 h-3.5 text-fuchsia-300 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"/></svg>
          <span>Share Summary</span>
        </button>
        <button id="twBtnExportVideo" type="button" title="Export 9:16 1080×1920 Travel Wrapped Video" class="w-full sm:w-auto sm:flex-1 py-2 px-3.5 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-fuchsia-400 hover:brightness-110 text-slate-950 font-extrabold text-[11px] uppercase tracking-wider whitespace-nowrap transition flex items-center justify-center gap-1.5 shadow-[0_0_20px_rgba(34,211,238,0.25)]">
          <svg class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
          <span>Export Video</span>
        </button>
      </div>
    `;

    document.body.appendChild(modal);

    // Build 10 interactive progress bar segments
    const progressTrack = modal.querySelector('#twProgressTrack');
    const segFills = [];
    WrappedCanvas.SLIDE_DEFS.forEach((def, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = `${idx + 1}. ${def.title}`;
      btn.className = 'h-1.5 rounded-full bg-white/20 overflow-hidden cursor-pointer hover:bg-white/35 transition';
      const fill = document.createElement('div');
      fill.className = 'h-full bg-white transition-none';
      fill.style.width = '0%';
      btn.appendChild(fill);
      btn.addEventListener('click', () => goToSlide(idx));
      progressTrack.appendChild(btn);
      segFills.push(fill);
    });

    const canvas = modal.querySelector('#twStoryCanvas');
    dom = {
      modal,
      segFills,
      canvas,
      ctx: canvas.getContext('2d', { alpha: false }),
      stageBox: modal.querySelector('#twStageBox'),
      yearSelect: modal.querySelector('#twYearSelect'),
      btnMonthly: modal.querySelector('#twBtnMonthly'),
      btnPlayPause: modal.querySelector('#twBtnPlayPause'),
      iconPlay: modal.querySelector('#twIconPlay'),
      iconPause: modal.querySelector('#twIconPause'),
      btnClose: modal.querySelector('#twBtnClose'),
      navPrev: modal.querySelector('#twNavPrev'),
      navNext: modal.querySelector('#twNavNext'),
      loadingOverlay: modal.querySelector('#twLoadingOverlay'),
      monthlyDrawer: modal.querySelector('#twMonthlyDrawer'),
      closeMonthly: modal.querySelector('#twCloseMonthly'),
      monthBars: modal.querySelector('#twMonthBars'),
      monthDetail: modal.querySelector('#twMonthDetail'),
      exportOverlay: modal.querySelector('#twExportOverlay'),
      exportStatus: modal.querySelector('#twExportStatus'),
      exportPct: modal.querySelector('#twExportPct'),
      exportBar: modal.querySelector('#twExportBar'),
      cancelExport: modal.querySelector('#twCancelExport'),
      btnDownloadPng: modal.querySelector('#twBtnDownloadPng'),
      btnShare: modal.querySelector('#twBtnShare'),
      btnExportVideo: modal.querySelector('#twBtnExportVideo')
    };

    bindEvents();
    return dom;
  }

  // --------------------------------------------------------------------------
  // 3. INTERACTIONS (SWIPE, TAP, KEYBOARD, MONTHLY DRAWER, EXPORT)
  // --------------------------------------------------------------------------
  function bindEvents() {
    dom.btnClose.addEventListener('click', close);
    dom.navPrev.addEventListener('click', () => stepSlide(-1));
    dom.navNext.addEventListener('click', () => stepSlide(1));
    dom.btnPlayPause.addEventListener('click', togglePlay);
    dom.btnMonthly.addEventListener('click', () => setMonthlyDrawer(!appState.monthlyDrawerOpen));
    dom.closeMonthly.addEventListener('click', () => setMonthlyDrawer(false));

    dom.yearSelect.addEventListener('change', async e => {
      appState.selectedYear = e.target.value;
      appState.slideIdx = 0;
      appState.slideElapsed = 0;
      await computeReport(false);
    });

    // Touch swipe & tap navigation on story canvas (deduplicate synthetic click after touch)
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartMs = 0;
    let lastTouchNavMs = 0;

    dom.canvas.addEventListener('touchstart', e => {
      if (!e.touches.length) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartMs = performance.now();
    }, { passive: true });

    dom.canvas.addEventListener('touchend', e => {
      if (!e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = performance.now() - touchStartMs;
      if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        lastTouchNavMs = performance.now();
        stepSlide(dx < 0 ? 1 : -1);
      } else if (Math.abs(dx) < 14 && Math.abs(dy) < 14 && dt < 350) {
        lastTouchNavMs = performance.now();
        const rect = dom.canvas.getBoundingClientRect();
        const relX = (e.changedTouches[0].clientX - rect.left) / Math.max(1, rect.width);
        stepSlide(relX < 0.32 ? -1 : 1);
      }
    }, { passive: true });

    // Click tap navigation on desktop (ignores synthetic click fired immediately after touch)
    dom.canvas.addEventListener('click', e => {
      if (performance.now() - lastTouchNavMs < 500) return;
      const rect = dom.canvas.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      stepSlide(relX < 0.32 ? -1 : 1);
    });

    // Export actions
    dom.btnDownloadPng.addEventListener('click', async () => {
      if (!appState.report) return;
      try {
        await WrappedExport.downloadCardImage(appState.report, appState.slideIdx, { customHandle: appState.customHandle });
        appState.onToast('Saved 1080×1920 insight card PNG!', 'success');
      } catch (err) {
        appState.onToast(err?.message || 'Failed to save card image', 'error');
      }
    });

    dom.btnShare.addEventListener('click', async () => {
      if (!appState.report) return;
      try {
        const res = await WrappedExport.shareSummaryCard(appState.report, { customHandle: appState.customHandle });
        if (res.shared) {
          appState.onToast(
            res.method === 'web_share' ? 'Shared Travel Wrapped summary!' : 'Downloaded summary card & copied caption!',
            'success'
          );
        }
      } catch (err) {
        appState.onToast(err?.message || 'Could not share summary card', 'error');
      }
    });

    dom.btnExportVideo.addEventListener('click', () => {
      if (!appState.report || appState.exportJob) return;
      dom.exportOverlay.classList.remove('hidden');
      dom.btnExportVideo.disabled = true;
      dom.exportPct.textContent = '0%';
      dom.exportBar.style.width = '0%';
      dom.exportStatus.textContent = 'Recording 9:16 Wrapped Video...';

      appState.exportJob = WrappedExport.exportWrappedVideo(appState.report, {
        customHandle: appState.customHandle,
        onProgress({ pct, slideTitle }) {
          dom.exportPct.textContent = `${pct}%`;
          dom.exportBar.style.width = `${pct}%`;
          dom.exportStatus.textContent = `Recording • ${slideTitle}`;
        },
        onComplete({ ext }) {
          appState.exportJob = null;
          dom.exportOverlay.classList.add('hidden');
          dom.btnExportVideo.disabled = false;
          appState.onToast(`Exported 1080×1920 Travel Wrapped video (.${ext})!`, 'success');
        },
        onError(err) {
          appState.exportJob = null;
          dom.exportOverlay.classList.add('hidden');
          dom.btnExportVideo.disabled = false;
          appState.onToast(err?.message || 'Video export failed', 'error');
        }
      });
    });

    dom.cancelExport.addEventListener('click', () => {
      if (appState.exportJob) {
        appState.exportJob.cancel();
        appState.exportJob = null;
      }
      dom.exportOverlay.classList.add('hidden');
      dom.btnExportVideo.disabled = false;
      appState.onToast('Wrapped video export cancelled', 'info');
    });

    // Keyboard shortcuts while Wrapped modal is open
    window.addEventListener('keydown', e => {
      if (!appState.isOpen) return;
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (appState.monthlyDrawerOpen) setMonthlyDrawer(false);
        else close();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        stepSlide(1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        stepSlide(-1);
      } else if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      }
    }, true);
  }

  function syncLoadingState() {
    if (!dom) return;
    dom.loadingOverlay.classList.toggle('hidden', !appState.isLoading);
  }

  function syncPlayButtons() {
    if (!dom) return;
    dom.iconPlay.classList.toggle('hidden', appState.playing);
    dom.iconPause.classList.toggle('hidden', !appState.playing);
  }

  function syncYearSelect() {
    if (!dom) return;
    const years = appState.availableYears || [];
    dom.yearSelect.innerHTML = '';
    for (let i = years.length - 1; i >= 0; i--) {
      const opt = document.createElement('option');
      opt.value = String(years[i]);
      opt.textContent = String(years[i]);
      dom.yearSelect.appendChild(opt);
    }
    if (years.length > 1) {
      const optAll = document.createElement('option');
      optAll.value = 'ALL';
      optAll.textContent = 'All Years';
      dom.yearSelect.appendChild(optAll);
    }
    dom.yearSelect.value = appState.selectedYear;
  }

  function setMonthlyDrawer(openState) {
    appState.monthlyDrawerOpen = !!openState;
    if (!dom) return;
    dom.monthlyDrawer.classList.toggle('hidden', !appState.monthlyDrawerOpen);
    if (appState.monthlyDrawerOpen) {
      renderMonthlyExplorer();
    }
  }

  function renderMonthlyExplorer() {
    if (!dom || !appState.report) return;
    const months = appState.report.monthly || [];
    const maxKm = Math.max(1, ...months.map(m => m.distanceKm));

    dom.monthBars.innerHTML = '';
    months.forEach((m, idx) => {
      const isSelected = idx === appState.selectedMonthIdx;
      const pct = m.distanceKm > 0 ? Math.max(12, Math.round((m.distanceKm / maxKm) * 100)) : 6;
      const col = document.createElement('button');
      col.type = 'button';
      col.className = 'flex flex-col items-center justify-end h-full gap-1 group cursor-pointer';
      col.innerHTML = `
        <div class="w-full rounded-t-md transition-all ${isSelected ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.65)]' : (m.hasData ? 'bg-slate-600 group-hover:bg-slate-400' : 'bg-slate-800')}" style="height:${pct}%"></div>
        <span class="text-[9px] font-bold ${isSelected ? 'text-emerald-300' : 'text-slate-400'}">${m.shortName[0]}</span>
      `;
      col.addEventListener('click', () => {
        appState.selectedMonthIdx = idx;
        renderMonthlyExplorer();
      });
      dom.monthBars.appendChild(col);
    });

    const active = months[appState.selectedMonthIdx] || months[0];
    if (!active) return;

    if (!active.hasData) {
      dom.monthDetail.innerHTML = `
        <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-4 text-center">
          <div class="text-sm font-extrabold text-white">${active.name}</div>
          <p class="text-xs text-slate-400 mt-1">No recorded travel activity in this month.</p>
        </div>
      `;
      return;
    }

    const longestStr = active.longestJourney
      ? `${Math.round(active.longestJourney.distKm).toLocaleString()} km (${active.longestJourney.modeLabel})${active.longestJourney.fromCity && active.longestJourney.toCity && active.longestJourney.fromCity !== active.longestJourney.toCity ? ` • ${active.longestJourney.fromCity} → ${active.longestJourney.toCity}` : ''}`
      : 'Unavailable';

    dom.monthDetail.innerHTML = `
      <div class="rounded-xl bg-slate-900/90 border border-slate-800 p-3.5 space-y-3">
        <div class="flex items-baseline justify-between">
          <div class="text-lg font-black text-white">${active.name}</div>
          <div class="text-xs font-bold text-emerald-300">${active.activeDays} active days</div>
        </div>
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-lg bg-slate-950/90 border border-slate-800 p-2">
            <div class="text-sm font-extrabold text-cyan-300">${Math.round(active.distanceKm).toLocaleString()} km</div>
            <div class="text-[9px] uppercase text-slate-400 font-bold">Distance</div>
          </div>
          <div class="rounded-lg bg-slate-950/90 border border-slate-800 p-2">
            <div class="text-sm font-extrabold text-white">${active.journeysCount}</div>
            <div class="text-[9px] uppercase text-slate-400 font-bold">Journeys</div>
          </div>
          <div class="rounded-lg bg-slate-950/90 border border-slate-800 p-2">
            <div class="text-sm font-extrabold text-amber-300">${active.placesCount}</div>
            <div class="text-[9px] uppercase text-slate-400 font-bold">Places</div>
          </div>
        </div>
        <div class="space-y-1.5 text-xs">
          <div class="flex justify-between gap-2"><span class="text-slate-400">Most active day</span><span class="font-bold text-slate-100 text-right">${active.busiestDay ? `${active.busiestDay.label} (${Math.round(active.busiestDay.distanceKm).toLocaleString()} km)` : 'Unavailable'}</span></div>
          <div class="flex justify-between gap-2"><span class="text-slate-400">Longest journey</span><span class="font-bold text-slate-100 text-right">${longestStr}</span></div>
          <div class="flex justify-between gap-2"><span class="text-slate-400">Top non-home spot</span><span class="font-bold text-slate-100 text-right">${active.topPlace ? `${active.topPlace.name} (${active.topPlace.visits}×)` : 'Unavailable'}</span></div>
        </div>
        ${active.observation ? `<div class="rounded-lg bg-emerald-950/50 border border-emerald-500/30 p-2.5 text-xs text-emerald-200 font-semibold">✦ ${active.observation}</div>` : ''}
      </div>
    `;
  }

  function goToSlide(idx) {
    const maxIdx = WrappedCanvas.SLIDE_DEFS.length - 1;
    appState.slideIdx = Math.max(0, Math.min(maxIdx, idx));
    appState.slideElapsed = 0;
    appState.lastFrameMs = performance.now();
    renderCurrentSlideFrame();
  }

  function stepSlide(delta) {
    const next = appState.slideIdx + delta;
    if (next < 0) {
      goToSlide(0);
    } else if (next >= WrappedCanvas.SLIDE_DEFS.length) {
      goToSlide(0);
    } else {
      goToSlide(next);
    }
  }

  function togglePlay() {
    appState.playing = !appState.playing;
    appState.lastFrameMs = performance.now();
    syncPlayButtons();
  }

  function renderCurrentSlideFrame() {
    if (!dom || !appState.report) return;
    const def = WrappedCanvas.SLIDE_DEFS[appState.slideIdx];
    const prog = Math.max(0, Math.min(1, appState.slideElapsed / Math.max(0.1, def.durationSec)));
    WrappedCanvas.renderSlide(dom.ctx, appState.report, appState.slideIdx, prog, {
      customHandle: appState.customHandle
    });

    dom.segFills.forEach((fill, idx) => {
      if (idx < appState.slideIdx) fill.style.width = '100%';
      else if (idx === appState.slideIdx) fill.style.width = `${(prog * 100).toFixed(1)}%`;
      else fill.style.width = '0%';
    });
  }

  function animationLoop(now) {
    if (!appState.isOpen) return;
    if (!appState.lastFrameMs) appState.lastFrameMs = now;
    const dt = Math.min(0.1, (now - appState.lastFrameMs) / 1000);
    appState.lastFrameMs = now;

    if (appState.report && appState.playing && !appState.monthlyDrawerOpen && !appState.isLoading) {
      const def = WrappedCanvas.SLIDE_DEFS[appState.slideIdx];
      appState.slideElapsed += dt;
      if (appState.slideElapsed >= def.durationSec) {
        if (appState.slideIdx < WrappedCanvas.SLIDE_DEFS.length - 1) {
          appState.slideIdx++;
          appState.slideElapsed = 0;
        } else {
          appState.slideElapsed = def.durationSec;
          appState.playing = false;
          syncPlayButtons();
        }
      }
      renderCurrentSlideFrame();
    }

    appState.rafId = requestAnimationFrame(animationLoop);
  }

  // --------------------------------------------------------------------------
  // 4. PUBLIC API FOR INDEX.HTML STUDIO INTEGRATION
  // --------------------------------------------------------------------------
  async function open() {
    if (!appState.rawJson) {
      appState.onToast('Upload your Google Maps Timeline JSON first to view Travel Wrapped.', 'info');
      return;
    }
    ensureDOM();
    appState.isOpen = true;
    appState.monthlyDrawerOpen = false;
    appState.slideIdx = 0;
    appState.slideElapsed = 0;
    appState.playing = true;
    appState.lastFrameMs = performance.now();

    dom.modal.classList.remove('hidden');
    dom.monthlyDrawer.classList.add('hidden');
    syncPlayButtons();
    syncYearSelect();

    if (!appState.report || appState.report.meta.selectedYear !== appState.selectedYear) {
      await computeReport(!appState.report);
    } else {
      renderCurrentSlideFrame();
    }

    if (appState.rafId) cancelAnimationFrame(appState.rafId);
    appState.rafId = requestAnimationFrame(animationLoop);
  }

  function close() {
    appState.isOpen = false;
    if (appState.rafId) {
      cancelAnimationFrame(appState.rafId);
      appState.rafId = 0;
    }
    if (appState.exportJob) {
      appState.exportJob.cancel();
      appState.exportJob = null;
    }
    if (dom) {
      dom.modal.classList.add('hidden');
      dom.exportOverlay.classList.add('hidden');
      dom.btnExportVideo.disabled = false;
    }
  }

  function setTimelineData(rawJson, opts = {}) {
    const isSameJson = appState.rawJson === rawJson;
    if (!isSameJson) {
      appState.rawJson = rawJson;
      appState.normalizedFallback = null;
      appState.report = null;
    }
    if (opts.selectedYear && String(opts.selectedYear) !== appState.selectedYear) {
      appState.selectedYear = String(opts.selectedYear);
      appState.report = null;
    }
    if (typeof opts.glitchFilter === 'boolean' && opts.glitchFilter !== appState.glitchFilter) {
      appState.glitchFilter = opts.glitchFilter;
      appState.normalizedFallback = null;
      appState.report = null;
    }
    if (Array.isArray(opts.availableYears)) appState.availableYears = opts.availableYears.slice();
    if (typeof opts.customHandle === 'string') appState.customHandle = opts.customHandle;
    if (typeof opts.onToast === 'function') appState.onToast = opts.onToast;
  }

  function setSelectedYear(year) {
    const next = String(year || 'ALL');
    if (next === appState.selectedYear) return;
    appState.selectedYear = next;
    if (appState.rawJson) {
      appState.report = null;
      if (appState.isOpen) computeReport(false);
    }
  }

  function setGlitchFilter(enabled) {
    appState.glitchFilter = !!enabled;
    if (appState.rawJson) {
      appState.report = null;
      if (appState.isOpen) computeReport(true);
    }
  }

  function setCustomHandle(handle) {
    appState.customHandle = String(handle || '').trim();
    if (appState.isOpen && appState.report) renderCurrentSlideFrame();
  }

  function clearData() {
    close();
    appState.rawJson = null;
    appState.normalizedFallback = null;
    appState.report = null;
    appState.availableYears = [];
    if (appState.worker) {
      try { appState.worker.postMessage({ id: ++appState.reqCounter, type: 'CLEAR' }); } catch (_) {}
    }
  }

  root.TravelWrappedApp = {
    open,
    close,
    setTimelineData,
    setSelectedYear,
    setGlitchFilter,
    setCustomHandle,
    clearData,
    getReport: () => appState.report
  };
})(typeof window !== 'undefined' ? window : globalThis);
