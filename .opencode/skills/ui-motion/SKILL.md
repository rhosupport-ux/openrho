---
name: ui-motion
description: How things move on any surface (web, iOS, Android, desktop, CLI) at all three scales - micro (icon swaps, number pops, toasts), COMPONENTS (toggles, connectivity buttons, sliders, segmented controls, lists, expanding groups) and SURFACES (control panels, sheets, menus, page changes). Springs in one vocabulary for every platform (spatial vs effects, duration and bounce), the measured Control Center reference, morph-don't-pop, gesture following and velocity hand-off, choreography, interruption, performance and reduced motion. Load before you animate anything, open or close a panel, build a toggle or slider, pick a duration or easing, or when motion looks "cheap", "floaty", "laggy", "bouncy", "robotic" or "pops in". Includes a spring converter, a page checker and a working component reference page.
---

# Motion

Morph, don't pop; blurred icon swaps; a control panel that arrives as one piece. This skill covers how micro
interactions, **components and whole surfaces** move, measured from a phone's control panel opening.

## 1. What motion is for
Motion explains a change the eye would otherwise have to work out: **where did this come from, where did it go,
what is connected to what, did my touch register.** If a movement answers none of those, cut it. Three scales:
| Scale | Examples | Where the rules live |
|---|---|---|
| Micro | a digit, a tick, an icon swap, a shake, a toast | §4 "Micro" below |
| Component | toggle, round connectivity button, slider, segmented control, list row, an expanding group | this skill, §4 |
| Surface | control panel, sheet, menu, dialog, page change | this skill, §3 and §5 |

## 2. Springs: one vocabulary for every platform
- **Spatial vs effects** (Material 3 Expressive): springs that **move** things (position, size, scale, rotation,
  corner shape) may overshoot; springs that change **effects** (colour, opacity, blur, elevation) never do (damping
  ratio 1). A colour that bounces past its value looks like a glitch.
- **Apple's two numbers:** perceptual `duration` and `bounce` (-1..1; 0 = no overshoot). Conversion (mass 1):
  `stiffness = (2π / duration)²`, `damping ratio = 1 - bounce` (bounce ≥ 0). Bounce 0.15 barely shows (0.5 %
  overshoot); 0.3 is clearly springy (about 4-5 %); above 0.4 is too much for UI (Apple's own advice).
- **When unsure: bounce 0.** Overshoot only where a hand moved the thing (a release, a fling, a tap that opens) and
  never on text, numbers or money.
- Size picks the spring: small components fast, surfaces default, full-screen slow. Material's tokens (ζ / k):
  fast spatial 0.9/1400, default 0.9/700, slow 0.9/300 (standard scheme); effects 1/3800, 1/1600, 1/800
  (about 150, 230, 330 ms to settle).
- **`spring.js`** converts any spring between Apple (duration, bounce), Material/Compose (ratio,
  stiffness), raw stiffness/damping and React Native, and prints the overshoot, the settle time and a CSS `linear()`
  curve. Checked against measured springs: stiffness 330 / damping 18 gives 16.5 % (measured 16 %), 216/20.6 gives
  4.4 % (measured about 4 %). **Never hand-type a `linear()` curve: generate it.**

## 3. The reference: Control Center opening, measured
Source: a screen recording of an iPhone's Control Center opening, 592 x 1280 at 59.94 fps (about 1.5 px per point), every frame
tracked (the blue Wi-Fi button's centre, the brightness fill's top, the record button, the backdrop's edge energy
and brightness). f = recording frame in that window.
| What | Measured | Rule it gives |
|---|---|---|
| Backdrop | sharp (edge energy 12.5) to fully blurred (1.4) and dimmed (mean brightness 114 → 61) in **2 frames, about 33 ms**, before any control is visible | **Feedback first.** The page steps back at once; the controls arrive after |
| Controls appear | first visible f56, opaque by about f62 (**about 100 ms fade**) while already moving | fade fast on an effects timing; don't wait for the fade to start moving |
| The group | every module moves **together**: Wi-Fi 461 → 368 px, brightness fill 625 → 537, record 916 → 845, the spread between them grows 455 → 477 (**scale about 0.95 → 1**). Rise about 60 pt | **A panel of controls arrives as one piece. No stagger.** Stagger is for content read in order (menu rows, lines of text), not for a set of controls |
| Pace | steady about 6.6 px a frame (f57-f65: following the finger), then a decay with **no overshoot**, within 1 px by about f78 (**about 200 ms tail, 360-420 ms in all**) | follow the finger 1:1, then hand its velocity to a **no-bounce spring** (fits Apple duration about 0.35-0.4 s) |
| Grouping | the four connectivity buttons sit in one glass platter; sliders are tall pills; each platter is a unit | the platter is what moves, expands and dims, not each icon |
| A control's state | on = solid colour fill (Wi-Fi blue, Bluetooth blue, airplane orange), off = glass with an ink icon; the record button turns from a ring to a filled state at the end | state is shown by **fill**, changed on an effects timing, never by a bounce |

A web rebuild of this reaches the backdrop at full in about 70 ms and the group within 1 px by about 400 ms with
0 % overshoot (sampled per frame in Chromium).

## 4. Components
- **Micro:** an icon that changes blurs out (4 px, 120 ms) as the new one blurs in; a number that changes pops
  (scale 1.06 → 1, 160 ms, no overshoot on money); a toast slides 8 px and fades in, out faster than in; a shake
  for a wrong code is 3 swings in about 300 ms, never for anything else.
- **Press:** shrink to about 0.92-0.96 **at once** on pointer-down (60 ms), spring back on release (snappy,
  bounce about 0.15). Feedback must start within 100 ms of touch or the control feels dead.
- **Round state buttons** (Wi-Fi, Bluetooth, mic, record): state change = fill and icon colour on the effects
  spring (about 150 ms); the press is the only movement. If the icon itself changes (record ring to stop), use the
  blurred icon swap (Micro, above). Connecting is a state too: "Connecting" shimmer or a spinner inside the
  button, then the fill; never fill first and fail later.
- **Switch (toggle):** the knob moves on a fast spatial spring, the track colour on effects. Dragged, the knob
  follows the finger and keeps its velocity on release (Apple's WWDC23 toggle example: no jump in velocity at start
  or end).
- **Slider:** the value follows the finger **1:1 with no animation** while dragging (any easing here feels like
  lag). Past the ends it **rubber-bands**: stretch = `(1 - 1/(over × 0.55 / size + 1)) × size` (Apple's scroll
  formula), and it springs back on release. A tap on the track animates to the value (fast spatial). The icon inside
  changes at thresholds (sun brightness, speaker waves) with an icon swap; a haptic tick at the ends and detents on
  phones.
- **Segmented control and tabs:** one indicator slides between options (spatial), labels change colour (effects).
  The indicator moves; the labels never jump.
- **Expanding a group** (long-press the connectivity platter; a card into its detail): **morph, don't pop.** The
  same box grows into its new size and its children keep their identity and slide to their new places; the rest
  steps back (opacity 0.25, blur 6 px, effects timing). Web: View Transitions (`view-transition-name`) or FLIP with
  transforms; iOS `matchedGeometryEffect`; Compose `SharedTransitionLayout`. Collapse runs it back.
- **Lists:** insert = the gap opens (height) then the row fades in; delete = the row fades then the gap closes;
  reorder = the others spring out of the way while the dragged row follows the finger. Height animations: grid
  `grid-template-rows: 0fr → 1fr` or FLIP, never animating `height` in px on many rows.
- **Status words and numbers:** the text swap and number pop (Micro, above); never animate a value someone is reading
  for long.

## 5. Surfaces
- **Come from where it lives:** a menu grows from its button, a sheet from the bottom edge, a side panel from its
  side, a control panel from the edge it is pulled from. Something that appears from nowhere has no address in the
  person's head (a box that pops in from nowhere).
- **Order:** backdrop first (§3), then the surface as one piece, then (only if it carries reading content) its
  rows on a short stagger (about 35 ms).
- **Leaving is faster than arriving** and accelerates (ease-in, about 100-160 ms; arrivals 180-480 ms). Material:
  emphasized decelerate in, accelerate out.
- **Dismiss by gesture** tracks the finger; on release, velocity decides (a flick closes even if it moved little).
- **Page changes:** push = the new page comes from the trailing edge while the old one shifts about a third and
  dims; back runs it in reverse; item → detail is a shared-element morph. Never cross-fade two whole pages whose
  layouts differ (it reads as a glitch).
- Budget: component motion under about 300 ms, surfaces under about 500 ms; nothing in the UI over 700 ms except
  ambient or celebratory moments (confetti, shimmer) and living backgrounds (§6b).

## 6. Choreography, interruption, performance
- **One leader.** In any moment one thing moves the most; everything else follows or holds still.
- **Never block input during motion.** The person may tap the next thing mid-animation; the UI must take it.
- **Interruptible:** a new target starts from the current position (and, with springs, the current velocity). On
  the web CSS transitions retarget from where they are; WAAPI and `motion.js` follow "newest call wins".
- **One `transition` list per element.** A later rule that sets `transition` replaces the whole list, so a "dim
  the others" rule can silently kill a slider's spring-back . Put every property
  the element ever animates in one list per state.
- Animate `transform` and `opacity` (and `filter` on small things) only; `transition: all` animates layout by
  accident. Blur is expensive on large areas: fade a pre-blurred layer instead of animating the radius.
- **Reduced motion** (mandatory): spatial motion becomes opacity only (100 ms); no parallax, no
  rubber-band stretch, no view-transition morph; end states identical. Honour the OS setting and the app's own.
## 6b. Living backgrounds are not UI motion
A hero scene that moves on its own (water, a pool table, swaying grass: the `background-*` skills) loops by design.
The "no infinite animations" rule is for controls; a living background follows its own rules instead: it pauses
off-screen and in hidden tabs, holds one still frame under reduced motion, answers touch and tilt, and stays cheap
(`background-design` and its `qa.mjs`). The motion checker skips `.bg-art` and `[data-life]`.

- **CLI:** a spinner only while work is really running (frames at least 80 ms apart); nothing animates when output
  is not a TTY; no motion for completed state (print it).

## 7. Anti-patterns
- Staggering a panel of controls; a backdrop that dims after the panel is already there.
- Easing on a slider while dragging; a knob that jumps at the start or end; a toggle that bounces its colour.
- Overshoot on text, numbers, money or colour; bounce above 0.4; linear movement.
- A surface that appears from nowhere; leaving slower than arriving; full-page cross-fades.
- `transition: all`; animating `height`/`top`/`width`; two rules that each set `transition` on one element.
- Hand-typed spring curves; infinite UI animations when nothing is waiting (living backgrounds excepted, §6b).

## 8. Verify before you say done
1. `node spring.js ...` for every spring you add: record overshoot and settle; generate its `linear()`.
2. Exercise the page (open panels, toggle, drag), then run `motion_check.js` in it (or
   `node ../design-rules/run.mjs index.html --only motion` for the page as it loads). It flags: no
   reduced-motion handling; `transition: all`; layout properties animated; components over 500 ms or anything over
   700 ms; ease-in or linear on things arriving; infinite animations with nothing waiting; running animations on
   layout properties (View Transition snapshots excepted). Fix or justify each row.
3. Sample the motion per frame (Playwright: read the transform every 16 ms after the trigger; or record the
   screen) and compare with §3: feedback within 2 frames, no overshoot where there should be none, settled when you
   say it is.
4. Turn on reduced motion and repeat: same end states, no movement.

## Sources
Apple WWDC23 "Animate with springs" (duration and bounce, velocity continuity, presets) and "Explore SwiftUI
animation"; Apple HIG Motion; Material 3 Expressive motion tokens (`ExpressiveMotionTokens.kt` in androidx Compose
material3: spatial vs effects springs); Material 3 easing and duration; CSS Easing 2 (`linear()`), CSS View
Transitions 1, Web Animations; Apple's rubber-band formula (UIScrollView, c = 0.55). Measurements: a frame-tracked Control Center
recording (§3). Tools tested: spring.js against measured and Material springs; motion_check.js on a reference page
(0 findings) and on 5 planted faults (all caught).
