# 22 background recipes

The video supplied the style names. These original recipes use browser primitives, are shipped under OpenRho's MIT license, and include two separately credited public-domain images. Each skill contains one copyable HTML block. The gallery examples are separate sites.

| Look | Smallest working recipe | License |
| --- | --- | --- |
| Felt texture | Use forest-green cloth, fine directional noise, and broad grazing light. | Original MIT |
| Fluted glass | Place a large luminous shape behind closely spaced vertical flutes. Compress and shift the source in each strip. | Original MIT |
| Thermal gradient | Ring a white-hot core with yellow, orange, magenta and violet temperature bands. Add a smaller hotspot. | Original MIT |
| Water ripples | Use curved bands in shallow-water teal. Displace crossing wave lines to mimic shifting caustics. | Original MIT |
| Speckled graphite | Set a near-black mineral base and raise a handful of silver flecks with a high-contrast alpha curve. | Original MIT |
| Single-hue landscape | Draw at least three overlapping ridges using one blue hue from pale mist to a deep foreground. | Original MIT |
| Blueprint grid | Stack minor and major square grids on drafting blue. Put a few faint dimension lines at the edge. | Original MIT |
| Halftone | Print rotated dot rows over two overlapping ink fields. Vary dot size by row or position. | Original MIT |
| Grainy gradient | Make a slow color blend in CSS. Overlay fine low-contrast fractal noise. | Original MIT |
| Grass texture | Scatter thin curved blades with consistent randomness, varied height, green shades and a few straw tips. | Original MIT |
| Dithered image | Draw an image at low resolution, then threshold luminance using a 4×4 Bayer matrix and two ink colors. | Original MIT |
| Paper texture | Use warm off-white stock with subtle fibers and a broad shadow near an edge. | Original MIT |
| Contour lines | Draw nested warped loops, closer where the surface changes quickly. Leave open space for text. | Original MIT |
| Cloud sky | Set an open blue sky. Blend clustered cloud highlights with cool undersides and broken edges. | Original MIT |
| Pixel mosaic | Draw a small color field and scale it with nearest-neighbor pixels. Treat each pixel as a visible tile. | Original MIT |
| Lens distortion | Map the same grid through a radial bulge inside a circle, with sharp straight lines outside it. | Original MIT |
| Stippled gradient | Scatter discrete dots whose density changes with position. Use a constant base color. | Original MIT |
| Square-dot grid | Repeat small squares on a larger transparent tile. Fade some dots using a mask to reserve breathing room. | Original MIT |
| Blurred photo | Use a licensed local photo, enlarge it slightly, apply CSS blur and add an independent dark scrim. | NASA public domain photo; original glue MIT |
| Iridescent shapes | Put spectral bands and sharp white highlights inside a single broad curved shape. Give it depth with a small shadow. | Original MIT |
| Impressionist painting | Use a verified public-domain painting as a large crop. Set a gentle scrim and credit it near the artwork. | Wikimedia Commons Public Domain Mark 1.0; original glue MIT |
| ASCII and pixels | Sample a low-resolution drawing and map its luminance to monospace glyphs. Hide the art from assistive technology. | Original MIT |

## Sources and reuse

- Existing OpenRho project skill discovery reads `.opencode/skills/<name>/SKILL.md`. Existing house design references were checked for spacing, legibility, static defaults and local media. The examples use one decorative layer to preserve solid, readable controls.
- [CSS gradients](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_images/Using_CSS_gradients), [SVG turbulence](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feTurbulence), [SVG displacement](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feDisplacementMap) and [Canvas pixel reads](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData) document the platform APIs. Recipe code is original.
- [Paper Shaders](https://github.com/paper-design/shaders) `@paper-design/shaders@0.0.84` was evaluated as an alternative for heatmap, water, fluted glass, paper, dithering and other looks. The pinned tarball includes Apache-2.0 LICENSE and NOTICE. These examples use local CSS/SVG/Canvas. No Paper source, binaries or runtime dependencies are redistributed.
- [Claude Monet, *Impression, Sunrise*, Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Claude_Monet,_Impression,_soleil_levant,_1872.jpg), PDM 1.0. Scaled locally and saved as WebP.
- [Apollo 17 crew, *The Blue Marble*, NASA via Wikimedia Commons](https://commons.wikimedia.org/wiki/File:The_Earth_seen_from_Apollo_17.jpg), public domain. Scaled locally and saved as WebP.

## Check the recipes

From a checkout with the locked Bun dependencies and Playwright Chromium installed, run `node --test tools/background-skills.test.mjs`. Set `CHROMIUM_PATH` to an existing headless shell if the default Playwright browser is unavailable. The test renders each block at 390 and 1440 pixels.
