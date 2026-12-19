---
name: background-blurred-photo
description: >-
  Apply blurred photo to a website background when asked for blurred photograph, out-of-focus photo, defocused photo, bokeh backdrop.
license: MIT
---

# Blurred photo

Use this for blurred photograph, out-of-focus photo, defocused photo, bokeh backdrop.

- Use a licensed local photo, enlarge it slightly, apply CSS blur and add an independent dark scrim.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height. Copy this skill's local `art.webp` alongside the page (the skill tool reports its base directory). Keep its attribution when publishing.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. Look for the original photo's color and silhouette without sharp detail or empty edges. Type stays clear.

```html
<div class="bg-art" aria-hidden="true">
<img src="./art.webp" alt="">
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#102034}
.bg-art img{object-fit:cover;filter:blur(19px);transform:scale(1.12);object-position:72% 44%}
.bg-art:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#111a2ad9,#19293f10)}
</style>
```

Image credit for the bundled sample: [Apollo 17 crew, *The Blue Marble*, NASA via Wikimedia Commons](https://commons.wikimedia.org/wiki/File:The_Earth_seen_from_Apollo_17.jpg), public domain. WebP conversion only.
