---
name: background-design
description: Route plain-English requests for expressive website backgrounds, "less flat", "make it alive", "it doesn't move", or a textured appearance. Use before building or improving a background.
license: MIT
metadata: { "openrho/autoinvoke": false }
---

# Choose a living website background

Call the matching `background-*` skill before editing the site. Prefer an explicit texture over a business-category association. For "less flat" alone, use paper texture for editorial work, blueprint for technical work and grainy gradient for dark or expressive work.

The bar for every page: a person opens it on a phone and says "wow, put that on a showcase page". A still picture never meets it.

- **Motion is the default.** Every recipe ships a living block: it moves on its own, slowly, from the first second. Never ship the background as a still image, a screenshot of the effect, or CSS that only changes on hover.
- **Every effect has a phone path.** A finger (tap, drag), scroll and tilt must change it. Hover is only the desktop extra. The block's `bgLife` loop already reads touch, pointer, scroll and device tilt (it asks iOS for tilt permission on the first tap).
- **Smooth on an iPhone.** Keep the block's loop: it pauses off-screen and in hidden tabs, caps the pixel ratio and lowers its resolution when frames run slow. Never animate `filter`, `box-shadow`, `width`, `height`, `top` or `left`; never blur a canvas every frame.
- **Reduced motion is the exception.** When the person's system asks for reduced motion, hold one beautiful still frame. Do not add pause buttons.
- **One bold thing.** The living background is the hero's memorable element. Keep the type, buttons and sections around it quiet and readable. The copy must hold 4.5:1 (3:1 for large type) against the brightest moment of the art behind it, not its average: give the text block a scrim that fades up from behind it (dark under light ink, pale under dark ink), use dark ink when the art is light, and put a small soft pill behind a brand name in a corner. A gesture hint ("drag the water") is optional; if you add one, give it its own pill and hold it to the same contrast.

| Words the user might say | Skill |
| --- | --- |
| felt, cloth, wool fibers | background-felt |
| vertical rippled glass, ribbed, reeded | background-fluted-glass |
| heatmap, infrared, false color, temperature bands | background-thermal-gradient |
| sunlit pool, rippling water, caustics | background-water-ripples |
| graphite, charcoal dust, carbon specks | background-speckled-graphite |
| one-color hills, monochrome mountains, misty ridges | background-single-hue-landscape |
| blueprint, engineering drawing, fine drafting grid | background-blueprint-grid |
| comic dots, screenprint, Ben Day, halftone | background-halftone |
| film grain on a color blend, noisy gradient | background-grainy-gradient |
| grass blades, meadow, turf | background-grass-texture |
| ordered two-tone pixels, dithered image | background-dithered-image |
| handmade paper, ivory paper, stationery | background-paper-texture |
| topographic, elevation rings, contour map | background-contour-lines |
| cumulus, drifting clouds, open blue sky | background-cloud-sky |
| chunky squares of color, low-res mosaic | background-pixel-mosaic |
| fisheye, bulging glass, lens warp | background-lens-distortion |
| stipple, scattered ink, spray-dot fade | background-stippled-gradient |
| LED matrix, square dots, pixel perforations | background-square-dot-grid |
| defocused photo, blurry photographic backdrop | background-blurred-photo |
| iridescent, pearlescent, rainbow chrome | background-iridescent-shapes |
| Monet, Impressionist art, visible painterly brushwork | background-impressionist-painting |
| ASCII, text-mode art, terminal characters | background-ascii-pixels |

## When the user says it is flat, still or not good enough

Treat "make it better", "it doesn't move", "it looks flat" as a rebuild of the hero, not a colour tweak. Read the page, then replace the old background layer with the recipe's living block (remove the old SVG or image layer), give the hero full height on a phone, move the copy to where the recipe says, and run the QA. Keep the user's content and sections.

## Pick the source asset

- Start with the user's asset or the recipe's local public-domain picture. For a requested generated image, use the connected and enabled RHOBEAR Imagine `imagine_generate`. If it returns a job ID, follow with `imagine_job_status`. For a requested historical painting, use a verified public-domain museum or Wikimedia file and credit the artist and source.
- For a requested 3D asset from a reference image, use the connected RHOBEAR Forge engine's `make` action. For explicit Blender work, use the connected GoRho `blender_tools` to list actions and `blender` to apply them. Use the actual tool names exposed by the connectors. When a connector is absent, use local media or the procedural recipe.
- Use system fonts or assets already provided by the project. Keep everything local: the block needs no library. Create a fresh layout for the user's subject; load the `frontend-design` skill for type, colour and layout choices that don't read as a template.
- Write a complete hero and one useful section in the first file. Add links only to sections already in that file.

## Check it like a person on a phone (required)

1. Run the design QA. Use the connected `design_qa` tool when there is one. Otherwise run `node <this skill's folder>/qa.mjs index.html --shots qa` from the project (it needs Playwright; `npm i -D playwright` if it is missing).
2. It opens the page at 390 px as a phone and checks: the hero moves, a finger drag changes it, tilt changes it, the text on the first screen keeps its contrast over the moving art, reduced motion holds still, the loop rests off-screen, the phone is not overloaded, no sideways scroll, no script errors. Fix every FAIL and run it again.
3. Open the frame strip it writes (0.5 s, 3 s, after a finger drag, after a tilt) and look at it. Ask honestly: is the background beautiful, clearly moving, and is the copy easy to read? Would I put this on a showcase page? If not, change the page and check again.
