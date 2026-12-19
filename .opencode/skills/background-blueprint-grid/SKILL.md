---
name: background-blueprint-grid
description: >-
  Apply blueprint grid to a website background when asked for blueprint, drafting grid, CAD lines, graph paper engineering.
license: MIT
---

# Blueprint grid

Use this for blueprint, drafting grid, CAD lines, graph paper engineering.

- Stack minor and major square grids on drafting blue. Put a few faint dimension lines at the edge.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Check that the two grid weights register at a glance and drawing lines stay away from body copy.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<g fill="none" stroke="#bce0ff" opacity=".56" transform="translate(353 108)">
  <path d="M28 0v30m214-30v30M18 14h234m-219-6-10 6 10 6m204-12 10 6-10 6M16 45h238v28H16zm34 28v196m170-196v196m-195 0h50m120 0h50M50 169h170m-135 52h100"/>
  <path stroke-dasharray="4 10" d="M135 32v257M0 156h280"/>
</g>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background-color:#153768;background-image:linear-gradient(90deg,#c5e0ff36 1px,transparent 1px),linear-gradient(#c5e0ff36 1px,transparent 1px),linear-gradient(90deg,#c5e0ff21 1px,transparent 1px),linear-gradient(#c5e0ff21 1px,transparent 1px);
      background-size:96px 96px,96px 96px,16px 16px,16px 16px}
</style>
```
