---
name: background-grainy-gradient
description: >-
  Apply grainy gradient to a website background when asked for grainy gradient, film grain gradient, noisy color blend.
license: MIT
---

# Grainy gradient

Use this for grainy gradient, film grain gradient, noisy color blend.

- Make a slow color blend in CSS. Overlay fine low-contrast fractal noise.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. See fine grain across both dark and bright colors. Large color transitions should stay smooth.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 760 460" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<filter id="gradient-grain" x="0%" y="0%" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency=".59" numOctaves="3" seed="8" stitchTiles="stitch"/>

</filter>
<rect width="100%" height="100%" opacity=".59" filter="url(#gradient-grain)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(ellipse at 71% 75%,#e9946d,transparent 42%),radial-gradient(ellipse at 83% 30%,#8c65c2,transparent 57%),linear-gradient(128deg,#16204b,#30225e)}
.bg-art svg{mix-blend-mode:soft-light}
</style>
```
