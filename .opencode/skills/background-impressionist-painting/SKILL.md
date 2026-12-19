---
name: background-impressionist-painting
description: >-
  Apply impressionist painting to a website background when asked for Impressionist painting, Monet, brushwork, painterly background.
license: MIT
---

# Impressionist painting

Use this for Impressionist painting, Monet, brushwork, painterly background.

- Use a verified public-domain painting as a large crop. Set a gentle scrim and credit it near the artwork.
- Paste the block as the first child of the hero. Set the hero to `position:relative; isolation:isolate; overflow:hidden` and give it content or a minimum height. Copy this skill's local `art.webp` alongside the page (the skill tool reports its base directory). Keep its attribution when publishing.
- Adapt the palette, art placement and the rest of the website to the brief. Set a smaller crop or a local scrim for contrast on narrow screens. Keep headings and controls as HTML.
- Check by eye. The brushwork should remain visible. Inspect the crop and title contrast at both widths.

```html
<div class="bg-art" aria-hidden="true">
<img src="./art.webp" alt="">
</div>
<style>
.bg-art{position:absolute;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg-art svg,.bg-art img,.bg-art canvas{display:block;width:100%;height:100%}
.bg-art{background:#36536a}
.bg-art img{object-fit:cover;object-position:66% 47%}
.bg-art:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#151f33ba,transparent 76%)}
</style>
```

Image credit for the bundled sample: [Claude Monet, *Impression, Sunrise*, 1872, Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Monet,_Impression,_soleil_levant,_1872.jpg), Public Domain Mark 1.0. WebP conversion only.
