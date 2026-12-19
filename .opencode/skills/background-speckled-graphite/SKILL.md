---
name: background-speckled-graphite
description: >-
  Apply speckled graphite to a website background when asked for speckled graphite, charcoal specks, black mineral, carbon flecks.
license: MIT
---

# Speckled graphite

Use this for speckled graphite, charcoal specks, black mineral, carbon flecks.

- Set a near-black mineral base and raise a handful of silver flecks with a high-contrast alpha curve.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Check for sparse sharp specks and a dim diagonal light. White lettering should feel separate from the dust.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 760 460" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<filter id="graphite-dust" x="0%" y="0%" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency=".71" numOctaves="2" seed="8" stitchTiles="stitch"/>
  <feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 5 0 -3"/>
</filter>
<rect width="100%" height="100%" opacity=".48" filter="url(#graphite-dust)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:linear-gradient(123deg,#13161a 17%,#3b3e46 50%,#17191e 83%)}
</style>
```
