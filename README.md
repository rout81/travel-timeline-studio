# Travel Timeline Studio

A single-file, zero-backend **9:16 vertical HD (1080×1920) video studio** that turns your **Google Maps Timeline JSON** export into a cinematic animated travel reel — complete with glowing routes, curved flight arcs, automatic travel chapters, a live distance odometer, an annual activity histogram, and 1-click MP4/WebM video export.

> **100% Local & Private:** Your location history is parsed and rendered entirely inside your browser using HTML5 Canvas. No data is ever uploaded to any server.

---

## Features

- **Zero-Build Static App:** Works directly from [`index.html`](index.html) + modular `js/wrapped/*.js` scripts — no build step, bundler, or backend server required.
- **Travel Wrapped (Spotify-Wrapped-Style Annual Recap):** Full-screen mobile-first 10-card vertical story experience with 14 measured/inferred travel stats, spatial place clustering, deterministic 8-archetype Travel Personality scoring, playful conditional insights, interactive 12-month recap explorer, PNG card download, social summary sharing, and 1080×1920 9:16 Wrapped video export — all computed locally in a Web Worker.
- **Broad Google Maps Format Support:**
  - Modern on-device exports (`location-history.json`, `Timeline.json`, `semanticSegments` or top-level arrays)
  - Legacy Google Takeout Semantic Location History (`timelineObjects`)
  - Legacy Google Takeout raw location pings (`Records.json` with `locations`)
- **Automatic Route Cleanup & Enrichment:**
  - **GPS Glitch / Teleport Filter** removes impossible speed spikes (`> 1,050 km/h` short jumps), round-trip teleport artifacts, and tiny `< 150 m` jitter.
  - **Breadcrumb Splicing** attaches intermediate GPS points to ground trips for smooth, accurate paths.
  - **Missing Flight Bridging** automatically detects large location gaps (`> 250 km`) and animates them as curved flight arcs.
- **Automatic Chaptering & Year Navigation:** Groups trips chronologically into color-coded regional chapters and defaults to your latest available year, with quick `◀ / ▶` year switching and an **All Years** view.
- **Two Map Renderers:**
  - **Satellite** — Dark-tinted ArcGIS World Imagery with lightweight canvas labels for popular hubs and your visited JSON locations (zero external label-tile overhead).
  - **Vector Dark** — Pure canvas dark-mode map with graticule grid, regional outlines, and city labels (works offline and avoids tile CORS restrictions).
- **Full Playback Studio:** Timeline scrubber with chapter markers, chapter jump buttons, variable playback speed (`0.25x` to `4.00x`), configurable reel durations (`25s`, `35s`, `45s`, `60s`), and an optional social handle watermark.
- **1-Click 9:16 Video Export:** Captures the native `1080×1920` canvas at `30 fps` (`8 Mbps`) via the browser's `MediaRecorder` API as `.mp4` (or `.webm` depending on browser codec support).

---

## Quick Start

### 1. Open the Studio

Choose whichever option is easiest for you:

- **Option A — Open directly in your browser:**
  1. Download or clone this repository:
     ```bash
     git clone https://github.com/rout81/travel-timeline-studio.git
     cd travel-timeline-studio
     ```
  2. Open `index.html` in a modern desktop browser (**Chrome**, **Edge**, or **Safari** recommended for video export).

- **Option B — Run a local static server (recommended for best reliability):**
  ```bash
  python3 -m http.server 8000
  ```
  Then visit [http://localhost:8000](http://localhost:8000) in your browser.

---

### 2. Export Your Google Maps Timeline JSON

Google Maps now stores Timeline data locally on your phone (rather than desktop Google Takeout).

#### On iOS (iPhone)
1. Open the **Google Maps** app.
2. Tap your **profile picture** (top right) → **Settings**.
3. Tap **Personal content** (or **Location & Privacy**).
4. Scroll to **Location settings** and tap **Export Timeline data**.
5. Tap **Continue**, choose **Save to Files**, and save `location-history.json`.
6. Transfer the `.json` file to your computer (e.g., via AirDrop or iCloud Drive).

#### On Android
1. Open your phone's **Settings** app (or in Google Maps: Profile → **Your Timeline** → `⋮` → **Location & privacy settings**).
2. Go to **Location** → **Location services** → **Timeline**.
3. Tap **Export Timeline data**.
4. Tap **Continue** and choose a folder to save `Timeline.json`.
5. Transfer the `.json` file to your computer (or open the studio on your device).

> Older Google Takeout archives (`Records.json` or monthly `Semantic Location History` JSON files) are also supported.

---

### 3. Load Your Timeline & Customize

1. **Upload your file** by dragging and dropping the `.json` file into the upload box, clicking **Select Timeline JSON File**, or clicking **Or Paste JSON Directly**.
2. **Choose a Year:** The studio automatically opens your most recent year with trips. Use the **Timeline Year** dropdown or `◀` / `▶` buttons to switch years or view **All Years**.
3. **Configure the Reel:**
   - **Reel Duration:** Pick `25`, `35`, `45`, or `60` seconds.
   - **Map Renderer:** Switch between **Satellite** and **Vector Dark**.
   - **GPS Glitch / Teleport Filter:** Enabled by default to strip GPS spikes and sub-150 m noise; toggle it off if you want every raw segment included.
   - **Optional Handle:** Leave blank or enter a handle (e.g., `@yourhandle`) to display beneath the top HUD.
4. **Preview & Fine-Tune:**
   - Click any entry in the **Chapters** list to jump straight to that leg.
   - Drag the timeline scrubber or adjust playback speed (`0.25x` – `4.00x`).

---

### 4. Export Your 9:16 Video

1. Set your preferred year, duration, map renderer, and playback speed.
2. Click **Export 9:16 Video (MP4)**.
3. The studio restarts from `00:00` and records the `1080×1920` canvas in real time while displaying live progress and a `REC 1080×1920` indicator.
4. When playback finishes, your browser automatically downloads `travel-timeline-<year>.mp4` (or `.webm` if your browser only supports WebM recording).

---

## Keyboard Shortcuts

Active whenever a timeline is loaded (and focus is not inside a text field):

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Step backward / forward by 2 seconds |
| `[` or `-` | Decrease playback speed (`-0.25x`) |
| `]` or `+` / `=` | Increase playback speed (`+0.25x`) |
| `0` | Reset playback speed to `1.00x` |

---

## Troubleshooting

- **"Export Failed" or blank satellite map during recording:**
  If satellite map tiles are blocked by network/CORS policies or you are offline, switch **Map Renderer** to **Vector Dark** and export again.
- **Video downloads as `.webm` instead of `.mp4`:**
  The studio automatically picks the highest-compatibility codec supported by your browser (`video/mp4;codecs=avc1.42E01E` → `video/mp4` → `video/webm;codecs=vp9` → `video/webm`). Chrome 126+, Edge, and Safari typically produce `.mp4`; older Chromium/Firefox builds fall back to `.webm`.
- **"All Routes Filtered by Glitch Filter":**
  If your file only contains short local walks (`< 150 m`), click **Disable Glitch Filter & Retry** in the error banner.
- **Truncated / Malformed JSON errors:**
  Make sure the export finished saving completely on your phone before transferring it, and confirm the file is raw `.json` (not a `.zip`, `.csv`, or `.kml`).

---

## Tech Stack

- Pure HTML5 Canvas (`1080×1920` native rendering)
- Vanilla JavaScript (zero build tools, zero npm dependencies)
- [Tailwind CSS CDN](https://cdn.tailwindcss.com) & [Inter](https://fonts.google.com/specimen/Inter) font for the studio interface
- ArcGIS World Imagery tiles (optional, for Satellite mode)
- Browser `MediaRecorder` + `canvas.captureStream(30)` API for local video capture
- Automated test suite: run `node tests/wrapped.test.js` (zero npm dependencies)
