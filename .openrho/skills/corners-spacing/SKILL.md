---
name: corners-spacing
description: How to set corner radii, padding, gaps and alignment on any surface (web, iOS, Android, desktop, CLI) so nested shapes look built, not assembled. Concentric corners with every edge case (uneven padding, borders, pills, padding larger than the radius, phone screen corners, squircles), the spacing scale and proximity, optical centering of icons and text, and touch targets. Load before you nest a rounded box in another, pick a padding or gap, centre an icon or a label, or when something looks "off", "bulgy", "cramped" or "floating". Includes a browser checker that finds non-concentric corners on a live page.
triggers: ["spacing", "corners", "corner", "padding", "margins", "gaps", "lined up", "line up", "misaligned", "alignment", "crooked", "too close together", "crammed"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# Corners and spacing

- **Page edges:** 20 px on a phone, 32 px or more on a desktop, for text and pictures alike. Set it once on a wrapper; add height with `padding-block`, which can't wipe it.
- **One left edge.** Everything in a section starts on the same line.
- **One scale:** 4, 8, 12, 16, 24, 32, 48, 64, 96. Sections 56 apart on a phone, 96 on a desktop.
- **Close means together:** inside a group, half the space there is between groups. A heading sits nearer its own text than the section above.
- **Nested corners:** inner radius = outer radius minus the padding between them.
- **Same kind, same size:** buttons in a row share height and padding.
- **Touch targets** 44 x 44 px, 8 px apart.
- **Full height:** `min-height: 100vh; min-height: 100svh`.

`FULL.md` has borders, phone screen corners and optical details.
