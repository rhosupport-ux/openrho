---
name: background-paper-texture
description: >-
  Apply paper texture to a website background when asked for paper grain, handmade paper, parchment, off-white stock.
license: MIT
---

# Paper texture

Use this for paper grain, handmade paper, parchment, off-white stock.

- Use warm off-white stock with subtle fibers and a broad shadow near an edge.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. See lightly uneven stock up close and a cream sheet from a distance. Copies should be easy to read.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 760 460" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<filter id="paper-fiber" x="0%" y="0%" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency=".71 .38" numOctaves="4" seed="8" stitchTiles="stitch"/>

</filter>
<rect width="100%" height="100%" opacity=".23" filter="url(#paper-fiber)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(ellipse at 53% 24%,#fff8e4 15%,#f4e8cc 63%,#ded0ad)}
.bg-art svg{mix-blend-mode:multiply}
</style>
```
