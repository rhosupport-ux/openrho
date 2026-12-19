---
name: background-square-dot-grid
description: >-
  Apply square-dot grid to a website background when asked for square dots, LED matrix, square point grid, pixel perforations.
license: MIT
---

# Square-dot grid

Use this for square dots, LED matrix, square point grid, pixel perforations.

- Repeat small squares on a larger transparent tile. Fade some dots using a mask to reserve breathing room.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Zoom in to confirm square corners and consistent pitch. Use distinct rounded shapes only for controls if needed.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<defs><pattern id="square-points" width="17" height="17" patternUnits="userSpaceOnUse"><rect x="7" y="7" width="3" height="3" fill="#355b42"/></pattern></defs>
<rect width="720" height="480" fill="url(#square-points)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 77% 33%,#d1ebd4,#ecf4e6 63%)}
.bg-art svg{mask-image:linear-gradient(115deg,transparent 0%,#000 65%)}
</style>
```
