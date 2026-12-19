---
name: background-cloud-sky
description: >-
  Apply cloud sky to a website background when asked for cloudscape, blue sky and soft clouds, cloudy sky, cumulus.
license: MIT
---

# Cloud sky

Use this for cloudscape, blue sky and soft clouds, cloudy sky, cumulus.

- Set an open blue sky. Blend clustered cloud highlights with cool undersides and broken edges.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for overlapping cloud lobes and clear blue space. Keep the effect still unless reduced motion is respected.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <filter id="sky-soft"><feTurbulence baseFrequency=".035" numOctaves="3" seed="5" result="noise"/><feDisplacementMap in="SourceGraphic" in2="noise" scale="22"/><feGaussianBlur stdDeviation="3"/></filter>
  <linearGradient id="sky-cloud" x2="0" y2="1"><stop stop-color="#fffdf3"/><stop offset=".66" stop-color="#e7f2f6"/><stop offset="1" stop-color="#9abbcf"/></linearGradient>
</defs>
<g fill="url(#sky-cloud)" filter="url(#sky-soft)">
  <path d="M215 315c14-35 45-45 74-31 16-43 44-56 77-37 16-68 120-84 153-9 53-23 95 8 98 37 40-12 88 16 103 43-98 28-370 35-505-3Z"/>
  <path opacity=".6" d="M-32 160c28-42 61-53 93-33 10-28 55-32 79 5 51-12 70 11 86 31-87 12-182 6-258-3Z"/>
</g>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:linear-gradient(#4480bb,#81bade 64%,#b5d3df)}
</style>
```
