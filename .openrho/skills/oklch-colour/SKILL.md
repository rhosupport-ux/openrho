---
name: oklch-colour
description: >-
  How to pick, build and check colour in OKLCH for any surface (web, iOS, Android, desktop, CLI): shade ramps, which step a button uses, hover/press/disabled, night mode, gradients, state colours, gamut and contrast. Load before you choose or change any colour, make a palette or ramp, add a button state, a gradient, a dark mode or a status colour, or when a colour "looks off" (muddy, neon, grey in the middle, too bright at night). Includes a stdlib checker that builds in-gamut ramps and measures WCAG contrast.
triggers: ["colors", "colours", "color palette", "colour palette", "palette", "washed out", "muddy", "dark mode looks", "nicer blue", "nicer green", "nicer red", "different color", "different colour", "contrast"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# Colour

- **Pick few:** one ground, one ink, one accent, maybe a second accent. Take the hue from the subject (its material, its light), not from habit.
- **Write it in OKLCH** (`oklch(lightness chroma hue)`) with a hex line before it. Equal lightness looks equally bright in every hue.
- **Buttons:** white text needs a fill at lightness 0.55 or lower. A light colour (yellow, lime, mint, cyan) gets dark text; never darken it to mud to keep white text.
- **Shades:** keep the hue and step the lightness evenly (about 0.1). Lower chroma for yellow, green and cyan as they darken, or they clip.
- **States:** hover one step darker, press two. Disabled is a pale step with a mid-tone label. Never opacity.
- **Dark theme:** design it, don't invert it. Neutral ground near `#121212`, accents lighter and less saturated.
- **Gradients:** `linear-gradient(in oklch, ...)`, so the middle doesn't go grey.

Check pairs: `python3 "<this folder>/oklch_check.py" pair <text> <ground>`; body text needs 4.5:1. `FULL.md` has ramps, wide-gamut screens and platforms.
