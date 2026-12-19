---
name: background-iridescent-shapes
description: >-
  Apply iridescent shapes to a website background when asked for iridescent, pearlescent, liquid chrome, oil slick, holographic shape.
license: MIT
---

# Iridescent shapes

Use this for iridescent, pearlescent, liquid chrome, oil slick, holographic shape.

- Put spectral bands and sharp white highlights inside a single broad curved shape. Give it depth with a small shadow.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Colors should travel along the shape like reflections. The part behind text can stay plain.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="chrome-spectrum" x1="0" y1="0" x2="1" y2=".88"><stop stop-color="#3a2f83"/><stop offset=".16" stop-color="#b9a2ff"/><stop offset=".29" stop-color="#fff7fc"/><stop offset=".36" stop-color="#ffc2ce"/><stop offset=".48" stop-color="#425cd3"/><stop offset=".60" stop-color="#73efd8"/><stop offset=".69" stop-color="#f7face"/><stop offset=".80" stop-color="#f1b3d3"/><stop offset=".92" stop-color="#6560b7"/><stop offset="1" stop-color="#32214d"/></linearGradient>
  <filter id="chrome-shadow"><feDropShadow dx="3" dy="20" stdDeviation="17" flood-color="#464075" flood-opacity=".28"/></filter>
</defs>
<path fill="url(#chrome-spectrum)" fill-rule="evenodd" filter="url(#chrome-shadow)" d="M464 52C624 28 693 138 648 242c-34 77-75 152-167 166-114 17-205-52-176-136 17-49 90-74 79-129-8-44 17-81 80-91Zm43 81c-44 0-60 34-56 69 6 55-54 70-56 104-2 37 42 46 77 30 55-26 77-76 97-124 16-38-11-79-62-79Z"/>
<path fill="none" stroke="#fffcff" stroke-width="3" opacity=".62" d="M347 251c31-29 74-62 56-114-9-26 10-58 45-67 68-18 126 5 157 33"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 63% 45%,#e7e6fb,#fbf8fa 67%)}
</style>
```
