---
name: oklch-colour
description: How to pick, build and check colour in OKLCH for any surface (web, iOS, Android, desktop, CLI): shade ramps, which step a button uses, hover/press/disabled, night mode, gradients, state colours, gamut and contrast. Load before you choose or change any colour, make a palette or ramp, add a button state, a gradient, a dark mode or a status colour, or when a colour "looks off" (muddy, neon, grey in the middle, too bright at night). Includes a stdlib checker that builds in-gamut ramps and measures WCAG contrast.
---

# OKLCH colour: how to choose colour you can defend

"Use OKLCH, not HSL"; "don't use different hues of the same colour, slightly
increase your chroma as the shades darken"; "if your gradients look grey in the middle, interpolate in oklch".
Those are true *for some colours*. This skill is what you need to apply them everywhere without breaking the
other half. Every number below was measured with `oklch_check.py`, not recalled.

## 1. What OKLCH is (enough to reason, not just copy)
- `oklch(L C H)`: **L** perceived lightness 0 (black) to 1 (white); **C** chroma, how far from grey (0 = grey;
  screens top out near 0.37, sRGB much lower and *different per hue and per L*); **H** hue angle in degrees
  (29 red, 55 orange, 100 yellow, 145 green, 200 cyan, 260 blue, 286 violet).
- It is the polar form of OKLab (Björn Ottosson, 2020), built so equal steps in L *look* equal across hues.
- **Why HSL lies:** HSL "lightness 50%" is arithmetic on RGB, not perception: yellow at 50% is far brighter
  than blue at 50%. Ramps built in HSL have uneven steps and buttons of "the same" lightness carry different weight.
- **The property you will use most:** in OKLCH, L predicts contrast almost independently of hue. Measured: the
  lightest L at which white text still reaches 4.5:1 is 0.550 (green) to 0.585 (red) for every hue at moderate
  chroma. So you can reason about contrast from L alone, then confirm with the script. In HSL you cannot.

## 2. Building a shade ramp (the algorithm, not the slogan)
1. **Fix the hue.** One hue per ramp. Exception: yellows (H 85-110) turn olive when darkened; let the dark
   steps drift toward orange (about -8° per step below the brand step). This is the one deliberate hue drift.
2. **Space L evenly.** A good ramp: top 0.962, step -0.103, seven steps (0.962 … 0.344). More steps = smaller ΔL.
3. **Chroma follows the gamut, not "+0.02 per step".** The sRGB gamut is a lopsided shape: how much chroma a
   colour can have depends on both L and H. Measured max chroma (sRGB):
   | L | violet 286 | red 29 | yellow 100 | green 145 | cyan 200 | blue 260 |
   |---|---|---|---|---|---|---|
   | 0.962 | 0.019 | 0.019 | 0.082 | 0.066 | 0.047 | 0.018 |
   | 0.756 | 0.131 | 0.146 | 0.157 | 0.238 | 0.129 | 0.125 |
   | 0.550 | 0.263 | 0.226 | 0.114 | 0.173 | 0.094 | 0.225 |
   | 0.344 | 0.200 | 0.141 | 0.072 | 0.108 | 0.059 | 0.141 |
   "Increase chroma as it darkens" holds for violet, blue and red down to the middle, then reverses. For yellow,
   orange, green and cyan it is **wrong**: their gamut shrinks as they darken, so a literal "+0.02" gives
   out-of-gamut colours that the browser silently clips (different browsers clip differently).
   **Rule:** chroma at each step = `fit × maxChroma(L, H)`, fit 0.85-0.95 (headroom so P3-to-sRGB mapping and
   rounding never clip). `python oklch_check.py ramp <hue> --fit 0.9` does this.
4. **Name steps by role, not number,** in code: `--fill`, `--fill-hover`, `--fill-press`, `--fill-off`,
   `--accent`, `--ring`. Raw steps appear only in the token file.
5. **Run the checker and read every line** (gamut, white-label contrast, ink-label contrast) before you ship.

## 3. Which step is the button (and what colour its label is)
- A white label needs the fill at **L ≤ ~0.55** (body text AA 4.5:1). A violet fill at step 5, L 0.550, gives 5.18:1.
- A label of 18.66px bold / 24px regular or larger, or an icon-only control, needs 3:1 (WCAG 2.2 SC 1.4.3 and
  1.4.11): L ≤ ~0.65 works.
- **Light brand colours (yellow, lime, cyan, mint) do not get white labels.** Their good-looking step is light
  (L 0.80-0.88); use dark ink (`#1d1d1f`) on them, and step *down in L* for hover. Do not drag a yellow to L 0.55
  to make white text work: it becomes olive (measured `#80721d`). Change the label, not the colour.
- Never decide contrast by eye on a bright monitor. Run `oklch_check.py pair <fg> <bg>`.

## 4. States
| State | Do | Why / don't |
|---|---|---|
| Hover | one step darker in L (5 → 6), same hue | Opacity hover mixes with whatever is behind and changes per ground |
| Press | two steps darker (5 → 7), or one step for small controls | Must still pass label contrast; it does when L drops |
| Disabled | a pale step (step 2) with a same-hue label (step 5); remove the shadow and pointer | Grey disabled reads as "a different control"; 50% opacity fails contrast unpredictably |
| Focus ring | 2px ground gap, then 2px ring at a step with ≥3:1 on the ground (for example step 5 on white 5.2:1, step 3 at night 8.4:1) | SC 1.4.11 / 2.4.13 |
| Selected row | a faint tint of the surface's own colour  | A colour jump looks like an error or a link |
Subtle UI (chips, tabs) may use a half step (ΔL 0.04-0.05) instead of a full one.

## 5. Night mode (never invert)
- Grounds are neutral (C = 0): for example `#121212` (L 0.18), cards one step lighter. No hue in a night ground.
- Accents and links **rise in L** (accent and ring move to about step 3) so they reach ≥4.5:1 on the dark ground.
- **Lower chroma on large coloured areas at night.** Saturated colours look brighter than their L
  (Helmholtz-Kohlrausch effect) and glow on dark grounds; a full-chroma banner at night is painful.
- A pale disabled step glares at night: use a plain surface with a soft label instead .

## 6. Gradients
- `linear-gradient(in oklch …)` keeps colour vivid through the middle; sRGB interpolation of two saturated
  colours dips toward grey. `in oklab` goes in a straight line: it also avoids the mud, never detours through
  an unrelated hue, but can desaturate between complementary colours.
- `in oklch` interpolates *hue* around the wheel: blue → yellow can travel through green (shorter hue) or
  through magenta (`longer hue`). Pick the direction on purpose; between near hues the default is fine.
- Always write the sRGB fallback **first**, then the `in oklch` line; old browsers drop the second.
- In product UI (forms, settings, checkout) gradients work best as accents: a meter, a chart fill, inside an image.
  A gradient page ground is a deliberate style choice (see the background-* skills), never a default.

## 7. State colours (green, amber, red, blue)
- Put them on the **same L ladder** as the ramp so "done" and "failed" carry equal weight; a neon green next to a
  dull red reads as a hierarchy you did not mean.
- Never carry meaning by hue alone (about 8% of men have red-green colour-vision deficiency): pair with an icon
  or a word, and keep a ΔL between ok/failed so they also differ in greyscale.
- Amber is for "waiting / needs you", never errors (an empty balance is amber, not a shake).

## 8. Gamut, displays and every platform
| Surface | How to write the colour |
|---|---|
| Web CSS | hex fallback first, then `oklch()`; `@supports (color: oklch(0 0 0))` for whole blocks. Browsers gamut-map out-of-range values (CSS Color 4), but differently; never rely on it: keep values in sRGB unless you deliberately target P3 with an sRGB fallback |
| Wide-gamut (P3) screens | P3 holds more chroma (iPhones, Macs). Use `@media (color-gamut: p3)` for a richer variant only if the sRGB version is the finished design |
| iOS (SwiftUI/UIKit) | precomputed values from `tokens.json`; `Color(.sRGB, red:…)` or `Color(.displayP3, …)` for the P3 variant; never compute OKLCH at run time |
| Android (Compose) | `Color(0xFF6D5BD0)` from tokens; P3 via `Color(r,g,b, colorSpace = ColorSpaces.DisplayP3)` |
| Desktop (Electron/Tauri) | same CSS as web |
| CLI / TUI | terminals know nothing of OKLCH: precompute hex; use 24-bit colour when `COLORTERM=truecolor`, otherwise map to the nearest of 256 (or 16) colours and re-check contrast against the user's terminal background; honour `NO_COLOR` |
| Images and video | colour inside pictures is free to be vivid; the ramp rules are for UI |

## 9. Borders and lines
Use alpha hairlines (`rgba(0,0,0,.08)` light, `rgba(255,255,255,.1)` night) so they blend into any
ground. A solid grey border looks wrong on a tinted card. Use few: a border around everything boxes the page in.

## 10. Anti-patterns (each has a fix above)
- "+0.02 chroma per step" applied to a yellow/green/cyan ramp → clipped colours. (§2.3)
- White label on a light brand colour, or a brand colour darkened to mud for white text. (§3)
- Opacity for hover/disabled. (§4)
- Inverting the light theme for night, or a violet/navy night ground. (§5)
- A gradient as a background, or an sRGB gradient between saturated colours. (§6)
- Neon success beside dull error. (§7)
- Trusting the browser's gamut mapping, or OKLCH computed at run time on a phone. (§8)

## 11. Verify before you say done
1. `python oklch_check.py ramp <hue> --fit 0.9`: every step in gamut, and the step you use for labels clears
   4.5:1 (or 3:1 for large text and UI parts).
2. `python oklch_check.py pair <fg> <bg>` for every text/ground and ring/ground pair you introduced, light
   AND night.
3. Screenshot light and night side by side and look: are the steps even? does any state look like another state?
4. Write the pairs you checked into the project's tokens file as a comment, so the next change re-checks them.

## A worked example
Hue 286 (violet), seven steps L 0.962…0.344. Fill step 5 `#6d5bd0` oklch(0.550 0.174 286) (5.18:1 with white);
hover 6 `#5234b8`; press 7 `#3b0198`; disabled 2 `#cccaff` with a step-5 label; ring step 5 (night 3); ground
`#ffffff`, cards `#f5f5f7`, night `#121212`; ink `#1d1d1f`. It uses fit ≈ 0.66 at step 5 (0.174 of 0.263
available): calmer than the gamut edge on purpose. Keep that calm when you add a hue.

## Sources
Björn Ottosson, "A perceptual color space for image processing" (2020, OKLab); CSS Color Module Level 4 (oklch(),
gamut mapping) and Level 4 Images (`in oklch` interpolation); WCAG 2.2 SC 1.4.3, 1.4.6, 1.4.11, 2.4.13; Evil
Martians, "OKLCH in CSS: why we moved from RGB and HSL" (2023); Charles Liu on OKLCH shade ramps. Measurements: `oklch_check.py`.
