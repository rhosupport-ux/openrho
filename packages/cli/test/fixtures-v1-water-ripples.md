---
name: background-water-ripples
description: >-
  Apply water ripples to a website background when asked for water ripples, pool caustics, refracted water, sunlight in a pool.
license: MIT
---

# Water ripples

Use this for water ripples, pool caustics, refracted water, sunlight in a pool.

- Use curved bands in shallow-water teal. Displace crossing wave lines to mimic shifting caustics.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for bright curved nets over turquoise water with crisp type on a calmer stretch.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <pattern id="water-grid" width="61" height="37" patternUnits="userSpaceOnUse">
    <path d="M-20 23Q12-8 43 23T106 23M15-38Q53-7 20 24T20 86" fill="none" stroke="#dcfff1" stroke-width="2.5"/>
  </pattern>
  <filter id="water-displace"><feTurbulence type="fractalNoise" baseFrequency=".014 .023" numOctaves="2" seed="4" result="ripples"/><feDisplacementMap in="SourceGraphic" in2="ripples" scale="58" xChannelSelector="R" yChannelSelector="G"/></filter>
</defs>
<rect width="720" height="480" fill="url(#water-grid)" filter="url(#water-displace)" opacity=".72"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:radial-gradient(at 66% 20%,#85e3d3,#167184 58%,#114c65)}
</style>
```
