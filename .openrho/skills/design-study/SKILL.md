---
name: design-study
description: Inspect a live web page or web app with Chrome DevTools Protocol and Playwright scripts to capture viewport screenshots, computed typography/colour/spacing facts, hover style diffs, click popups, and canvas/WebGL/video mechanics, then turn those observed measurements into a clean-room reusable "look-*" design skill. Use when asked to study how a website or product page looks, moves, hovers, or structures its launch flow, or to build a reusable visual design skill from a URL.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
---

# Design study: from a live web page to a reusable design skill

**In short:** capture the page in a real browser (screenshots down the page, every hover, every click, plus a
non-headless GPU browser when WebGL or video playback is involved), inspect how each effect works, and write a
`look-<site>` design skill with exact measured specifications that a builder can follow without needing the
original page or its screenshots.

## Rules that bind this job
- **Spec, never code.** Rebuild from observed behaviour. Never paste a third-party site's proprietary code into
  an AI, and never ship their assets, copy/wording, logos, custom glyph shapes, screenshots, or videos. Measured
  numbers (sizes, timings, radii, spacing, contrast) are specification facts. Respect the target site's Terms of
  Service.
- **Open source is different.** If the target product's source code is under a permissive open-source licence
  (check with `gh search repos <name> --json license`, e.g., MIT or Apache 2.0), code may only be reused by
  following all licence terms: preserve copyright headers, mark modified files, carry any `NOTICE` file, and
  credit the upstream project.
- **Record clear design critique.** Note what works well on the page, what feels flat, and where an interaction
  stops short so your implementation can improve on it.
- **Never "this is a demo"** in interactive showcases built from a study: interactive product showcases should
  feel like real working controls.

## Prerequisites
- Google Chrome or Chromium (`google-chrome`)
- Node.js and `playwright-core` (`npm install playwright-core`)

## Steps (about an hour per site)
1. **Start headless Chrome with a local debug port:**
   `google-chrome --headless=new --remote-debugging-port=9333 --remote-debugging-address=127.0.0.1 --user-data-dir=./chrome-profile --window-size=1440,900 about:blank &`
   Check: `curl -s http://127.0.0.1:9333/json/version`. Kill the background Chrome process when done. (If you use
   a different debug URL, set `CDP_URL=http://127.0.0.1:<port>` for the scripts below.)
2. **Capture layout, computed styles, hovers, and clicks** (using the Playwright scripts in `tools/`):
   - `node tools/capture.js <url> cap/<site> [width] [height]` → `scroll-NN.png` down the page, `full.png`, and
     `facts.json` (fonts, sizes, colours, backgrounds, radii, shadows, transitions, backdrop-filters, blend
     modes, gaps, paddings, max-widths, headings, canvases, videos, running animations, CTAs/links, loaded
     scripts, `:root` CSS variables, and visible text). Set `UA="..."` to a Windows/macOS Chrome user-agent when
     a site varies its hero or download button per OS.
   - `node tools/hoverall.js <url> cap/<site>/hover '<region selector>'` → before/after crop per interactive
     element and `hover.json` (which computed styles change on hover, the cursor, and any tooltip).
   - `node tools/clickin.js <url> cap/<site>/clicks '<region selector>' "<text>"...` → clicks matching controls
     inside a region and captures what opens (menus, listboxes, dialogs, expanding rows).
   - `node tools/clicks.js <url> cap/<site>/page-clicks "<text>"...` → clicks text targets across the page and
     saves before/after crops plus popup text.
   - `node tools/findsel.js <url> "<visible text>"` → prints the ancestor DOM chain (tag, id, classes, width,
     height, dataset keys) so you can choose a reliable region selector.
3. **Effects that need a GPU or real media playback** (video, WebGL) often do not render in headless mode. Launch
   a regular (headed) local Chrome window with `--remote-debugging-port=9333 --remote-debugging-address=127.0.0.1 --user-data-dir=./chrome-gpu-profile`,
   open the URL in a tab, and run `node tools/probe.js <url-substring> cap/<site>/probe [x0,y0,x1,y1] [steps]` to
   sweep the mouse across the hero/effect region and capture frames.
4. **Find the mechanism.** `probe.js` writes `probe.json` listing canvases (`2d` vs `webgl`), videos (`src`,
   playing state, `readyState`), and loaded JS/media/shader/WASM/font resources. To understand how a visual
   effect is driven, search the loaded scripts for `getContext`, `drawImage`, `getImageData`, `fillText`,
   `requestAnimationFrame`, `pointermove`, or shader text (`gl_FragColor`), formatting minified JS locally with
   `npx -y prettier --parser babel` if needed, and check SSR/hydration metadata in the HTML. Document the
   mechanism as a clean-room technical spec — never copy code.
5. **Write the reusable skill** at `skills/look-<site>/SKILL.md`. Include sections:
   *In short* · *Design notes (strengths and weaknesses)* · *Anatomy (measured layout, type, colour, radii,
   spacing)* · *The signature effect (how it works, parameters, how to build your own original version,
   reduced-motion and mobile fallbacks)* · *Interaction vocabulary (hover and click states)* · *How the page
   converts (section order, pricing/plan placement, CTAs)* · *Use it / don't*. Write every measurement clearly so
   the skill works standalone without shipping third-party screenshots.
6. **Feature gap list (optional):** when studying a product in your own category, write a separate local note of
   concrete UX improvements worth building in your own app.
