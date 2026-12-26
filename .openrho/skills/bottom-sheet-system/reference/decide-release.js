// Where a bottom sheet goes when the finger lets go (SKILL.md Step 3, Rules 2 and 3).
// Pure function, no dependency. Use it as an ES module in the app, or run `node decide-release.js` to check it.
//
// pos       sheet height now, in % of the visible screen (0 = hidden)
// from      the height (in %) the sheet rested at when the drag started
// velocity  px per ms over the last 100 ms of the drag; positive = moving DOWN
// heights   resting heights in %, lowest first, read from --ds-sheet-peek / -half / -full
// opts      { flick: --ds-motion-flick, dismissShare: --ds-sheet-dismiss } (read from design tokens; no defaults
//           here on purpose, so a missing token shows up as an error, not as a silent number)
// returns   one of the heights, or "close"
export function decideRelease(pos, from, velocity, heights, opts) {
  const { flick, dismissShare } = opts;
  if (!(flick > 0) || !(dismissShare > 0)) throw new Error('decideRelease: flick and dismissShare tokens are missing');
  const lowest = heights[0];

  // index of the height the drag started from (nearest, in case `from` is not exactly a height)
  let idx = 0;
  heights.forEach((h, i) => { if (Math.abs(h - from) < Math.abs(heights[idx] - from)) idx = i; });

  // Rule 3a: a flick moves one height in its direction, or closes from the lowest.
  if (velocity > flick) return idx === 0 ? 'close' : heights[idx - 1];
  if (velocity < -flick) return heights[Math.min(idx + 1, heights.length - 1)];

  // Rule 3b: a slow release below the lowest height closes only past dismissShare of it.
  if (pos < lowest) return (lowest - pos) > lowest * dismissShare ? 'close' : lowest;

  // Rule 2: otherwise the nearest height. Nothing in between.
  let best = heights[0];
  for (const h of heights) if (Math.abs(h - pos) < Math.abs(best - pos)) best = h;
  return best;
}

// Checks: [pos, from, velocity, heights, expected]. Token values: flick = 0.5 px/ms, dismissShare = 0.5.
export const RELEASE_CASES = [
  [85, 92, 0.1, [15, 50, 92], 92],        // nearest
  [45, 92, 0.1, [15, 50, 92], 50],        // nearest
  [30, 50, 0.1, [15, 50, 92], 15],        // nearest
  [42, 50, 1.4, [15, 50, 92], 15],        // flick down: one step (1.4 px/ms)
  [13, 15, 1.4, [15, 50, 92], 'close'],   // flick from the lowest: close
  [10, 15, 0.1, [15, 50, 92], 15],        // 33% below peek: back
  [6, 15, 0.1, [15, 50, 92], 'close'],    // 60% below peek: close
  [30, 50, 0.1, [50], 50],                // one height, 40% down: back
  [20, 50, 0.1, [50], 'close'],           // one height, 60% down: close
  [55, 50, -0.9, [15, 50, 92], 92],       // flick up: one step
];

const isMain = typeof process !== 'undefined' && process.argv && import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const opts = { flick: 0.5, dismissShare: 0.5 };
  const failed = RELEASE_CASES.filter(([p, f, v, h, want]) => decideRelease(p, f, v, h, opts) !== want);
  console.log(failed.length ? `FAILED ${failed.length}: ${JSON.stringify(failed)}` : `release checks passed (${RELEASE_CASES.length}/${RELEASE_CASES.length})`);
  if (failed.length) process.exit(1);
}
