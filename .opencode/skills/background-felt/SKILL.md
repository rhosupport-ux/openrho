---
name: background-felt
description: >-
  Apply felt texture to a website background when asked for felt, wool, fuzzy fibers, pool table cloth.
license: MIT
---

# Felt texture

Use this for felt, wool, fuzzy fibers, pool table cloth.

- Use forest-green cloth, fine directional noise, and broad grazing light.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for matted fibers that stay visible on a phone. Keep navigation and lettering crisp.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 760 460" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
<filter id="felt-fibers" x="0%" y="0%" width="100%" height="100%">
  <feTurbulence type="fractalNoise" baseFrequency=".55 .25" numOctaves="4" seed="8" stitchTiles="stitch"/>

</filter>
<rect width="100%" height="100%" opacity=".60" filter="url(#felt-fibers)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(ellipse at 38% 25%,#44795a,#12382b 63%,#09251b)}
.bg-art svg{mix-blend-mode:soft-light}
</style>
```
