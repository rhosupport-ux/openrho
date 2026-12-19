---
name: background-halftone
description: >-
  Apply halftone to a website background when asked for halftone, Ben Day dots, offset-print photo, screenprint dots.
license: MIT
---

# Halftone

Use this for halftone, Ben Day dots, offset-print photo, screenprint dots.

- Print rotated dot rows over two overlapping ink fields. Vary dot size by row or position.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for a diagonal print screen with growing dots and warm paper visible between them.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs>
  <pattern id="print-dots" width="27" height="27" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)">
    <circle cx="6" cy="6" r="5" fill="#942043"/><circle cx="20" cy="20" r="7" fill="#c42852"/>
  </pattern>
  <radialGradient id="print-fade"><stop offset=".6" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
  <mask id="print-mask"><ellipse cx="457" cy="190" rx="340" ry="250" fill="url(#print-fade)"/></mask>
</defs>
<path fill="#f3a5ae" d="M268 480 430 0h290v480Z"/>
<rect width="720" height="480" fill="url(#print-dots)" mask="url(#print-mask)"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#ffe9cd}
</style>
```
