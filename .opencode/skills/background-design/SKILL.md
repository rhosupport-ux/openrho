---
name: background-design
description: Route plain-English requests for expressive website backgrounds, "less flat", or a textured appearance. Use before building a requested background.
license: MIT
---

# Choose a website background

Call the matching `background-*` skill before editing the site. Prefer an explicit texture over a business-category association. For "less flat" alone, use paper texture for editorial work, blueprint for technical work and grainy gradient for dark or expressive work.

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

## Pick the source asset

- Start with the user's asset or the recipe's local public-domain picture. For a requested generated image, use the connected and enabled RHOBEAR Imagine `imagine_generate`. If it returns a job ID, follow with `imagine_job_status`. For a requested historical painting, use a verified public-domain museum or Wikimedia file and credit the artist and source.
- For a requested 3D asset from a reference image, use the connected RHOBEAR Forge engine's `make` action. For explicit Blender work, use the connected GoRho `blender_tools` to list actions and `blender` to apply them. Use the actual tool names exposed by the connectors. When a connector is absent, use local media or the procedural recipe.
- Use system fonts or assets already provided by the project. Build directly from the selected block without looking for extra libraries or fonts. CSS, SVG and Canvas backgrounds work on their own. Keep the effect behind the content and create a fresh layout for the user's subject.
- Write a complete hero and one useful section in the first file. Keep the first write under 180 lines. Add links only to sections already in that file. Check the first version before adding sections or interactions.
- Render at phone and desktop widths using the available browser. Open the screenshots and check the skill's visual cue, headline contrast, and horizontal overflow.
