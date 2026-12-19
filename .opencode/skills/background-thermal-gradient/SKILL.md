---
name: background-thermal-gradient
description: >-
  Apply thermal gradient to a website background when asked for thermal, heatmap, infrared, false color, heat signature.
license: MIT
---

# Thermal gradient

Use this for thermal, heatmap, infrared, false color, heat signature.

- Ring a white-hot core with yellow, orange, magenta and violet temperature bands. Add a smaller hotspot.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Read at least four distinct bands around the brightest spot. Move the hotspot away from important copy.

```html
<div class="bg-art" aria-hidden="true">

</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#26124e;
      background-image:radial-gradient(ellipse at 6% 106%,#ffe48a 0 6%,#ff7b32 7% 12%,#e93687 13% 18%,#872a98 19% 23%,transparent 24%),
      radial-gradient(ellipse at 73% 37%,#fff5b0 0 5%,#ffd248 6% 10%,#ff7429 11% 17%,#e72e70 18% 24%,#ae248c 25% 30%,#63278a 31% 39%,#26124e 40%)}
</style>
```
