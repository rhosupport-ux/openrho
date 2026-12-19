---
name: background-fluted-glass
description: >-
  Apply fluted glass to a website background when asked for fluted glass, ribbed glass, reeded glass, vertical translucent ridges.
license: MIT
---

# Fluted glass

Use this for fluted glass, ribbed glass, reeded glass, vertical translucent ridges.

- Place a large luminous shape behind closely spaced vertical flutes. Compress and shift the source in each strip.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for straight ribs with a highlight and a shadow at each edge, and for the light source to break across the ribs.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="glass-edge"><stop stop-color="#fff" stop-opacity=".35"/><stop offset=".25" stop-color="#fff" stop-opacity=".04"/><stop offset=".78" stop-color="#251015" stop-opacity=".1"/><stop offset="1" stop-color="#200b0a" stop-opacity=".57"/></linearGradient>
  <radialGradient id="glass-light" cx="66%" cy="47%" r="65%"><stop stop-color="#ffebc5"/><stop offset=".27" stop-color="#f79859"/><stop offset=".68" stop-color="#7d352f"/><stop offset="1" stop-color="#2a181e"/></radialGradient>
  <pattern id="glass-ribs" width="17" height="480" patternUnits="userSpaceOnUse"><path d="M0 0H17V480H0Z" fill="url(#glass-edge)"/></pattern>
  <filter id="glass-warp"><feTurbulence baseFrequency=".105 .002" numOctaves="1" seed="3" result="wave"/><feDisplacementMap in="SourceGraphic" in2="wave" scale="29" xChannelSelector="R" yChannelSelector="R"/></filter>
</defs>
<rect x="-32" y="-32" width="784" height="544" fill="url(#glass-light)" filter="url(#glass-warp)"/>
<rect width="720" height="480" fill="url(#glass-ribs)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#402322}
.bg-art svg{position:absolute;inset:0}
</style>
```
