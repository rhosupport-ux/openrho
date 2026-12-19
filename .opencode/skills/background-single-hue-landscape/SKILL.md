---
name: background-single-hue-landscape
description: >-
  Apply single-hue landscape to a website background when asked for one-color mountains, monochrome landscape, single-hue hills, duotone terrain.
license: MIT
---

# Single-hue landscape

Use this for one-color mountains, monochrome landscape, single-hue hills, duotone terrain.

- Draw at least three overlapping ridges using one blue hue from pale mist to a deep foreground.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for separate silhouettes and atmosphere between ridges. Keep hills recognizably landscape-shaped.

```html
<div class="bg-art" aria-hidden="true">
<svg viewBox="0 0 720 480" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
<circle cx="523" cy="142" r="44" fill="#dbeaf8"/>
<path d="M0 298 100 177 157 223 239 137 277 178 351 107 423 206 480 185 555 251 627 153 720 259V480H0Z" fill="#7fa8cc"/>
<path d="M0 294 91 251 178 326 236 248 305 298 381 217 439 242 511 322 606 264 720 314V480H0Z" fill="#4a78a4"/>
<path d="M0 369 104 318 215 389 321 335 393 361 490 313 609 358 720 330V480H0Z" fill="#285279"/>
<path d="M0 395 132 433 226 412 309 442 470 389 578 427 720 374V480H0Z" fill="#172f49"/>
</svg>
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:linear-gradient(#b8d4ed,#5b8ab5)}
</style>
```
