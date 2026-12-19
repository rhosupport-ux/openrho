---
name: background-contour-lines
description: >-
  Apply contour lines to a website background when asked for topographic lines, contour map, elevation lines, terrain contours.
license: MIT
---

# Contour lines

Use this for topographic lines, contour map, elevation lines, terrain contours.

- Draw nested warped loops, closer where the surface changes quickly. Leave open space for text.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Adjacent lines should never cross. At phone size you should still see a cluster of nested outlines.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<defs><path id="terrain-loop" d="M28-89C102-108 173-43 150 8S114 102 39 105-45 74-103 52-142-10-113-52-43-70 28-89Z"/></defs>
<g transform="translate(410 205)" fill="none" stroke="#2e5a48" opacity=".67">
  <use href="#terrain-loop" transform="scale(.25)" stroke-width="4"/><use href="#terrain-loop" transform="scale(.39)" stroke-width="2.56"/><use href="#terrain-loop" transform="scale(.55)" stroke-width="1.82"/><use href="#terrain-loop" transform="scale(.74)" stroke-width="1.35"/><use href="#terrain-loop" transform="scale(.95)" stroke-width="1.05"/><use href="#terrain-loop" transform="scale(1.13)" stroke-width=".89"/><use href="#terrain-loop" transform="scale(1.32)" stroke-width=".76"/><use href="#terrain-loop" transform="scale(1.56)" stroke-width=".64"/><use href="#terrain-loop" transform="scale(1.79)" stroke-width=".56"/><use href="#terrain-loop" transform="scale(2.03)" stroke-width=".49"/><use href="#terrain-loop" transform="scale(2.3)" stroke-width=".44"/><use href="#terrain-loop" transform="scale(2.56)" stroke-width=".39"/>
</g>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:linear-gradient(137deg,#edf0d8,#91ac86)}
</style>
```
