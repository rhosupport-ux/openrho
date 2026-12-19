import fs from "node:fs"
import path from "node:path"
import asciiPixels from "../../../.opencode/skills/background-ascii-pixels/SKILL.md" with { type: "text" }
import blueprintGrid from "../../../.opencode/skills/background-blueprint-grid/SKILL.md" with { type: "text" }
import blurredPhoto from "../../../.opencode/skills/background-blurred-photo/SKILL.md" with { type: "text" }
import blurredPhotoImage from "../../../.opencode/skills/background-blurred-photo/art.webp" with { type: "file" }
import cloudSky from "../../../.opencode/skills/background-cloud-sky/SKILL.md" with { type: "text" }
import contourLines from "../../../.opencode/skills/background-contour-lines/SKILL.md" with { type: "text" }
import recipes from "../../../.opencode/skills/background-design/RECIPES.md" with { type: "text" }
import design from "../../../.opencode/skills/background-design/SKILL.md" with { type: "text" }
import ditheredImage from "../../../.opencode/skills/background-dithered-image/SKILL.md" with { type: "text" }
import felt from "../../../.opencode/skills/background-felt/SKILL.md" with { type: "text" }
import flutedGlass from "../../../.opencode/skills/background-fluted-glass/SKILL.md" with { type: "text" }
import grainyGradient from "../../../.opencode/skills/background-grainy-gradient/SKILL.md" with { type: "text" }
import grassTexture from "../../../.opencode/skills/background-grass-texture/SKILL.md" with { type: "text" }
import halftone from "../../../.opencode/skills/background-halftone/SKILL.md" with { type: "text" }
import impressionistPainting from "../../../.opencode/skills/background-impressionist-painting/SKILL.md" with { type: "text" }
import impressionistPaintingImage from "../../../.opencode/skills/background-impressionist-painting/art.webp" with { type: "file" }
import iridescentShapes from "../../../.opencode/skills/background-iridescent-shapes/SKILL.md" with { type: "text" }
import lensDistortion from "../../../.opencode/skills/background-lens-distortion/SKILL.md" with { type: "text" }
import paperTexture from "../../../.opencode/skills/background-paper-texture/SKILL.md" with { type: "text" }
import pixelMosaic from "../../../.opencode/skills/background-pixel-mosaic/SKILL.md" with { type: "text" }
import singleHueLandscape from "../../../.opencode/skills/background-single-hue-landscape/SKILL.md" with { type: "text" }
import speckledGraphite from "../../../.opencode/skills/background-speckled-graphite/SKILL.md" with { type: "text" }
import squareDotGrid from "../../../.opencode/skills/background-square-dot-grid/SKILL.md" with { type: "text" }
import stippledGradient from "../../../.opencode/skills/background-stippled-gradient/SKILL.md" with { type: "text" }
import thermalGradient from "../../../.opencode/skills/background-thermal-gradient/SKILL.md" with { type: "text" }
import waterRipples from "../../../.opencode/skills/background-water-ripples/SKILL.md" with { type: "text" }

const files = {
  "background-ascii-pixels/SKILL.md": asciiPixels,
  "background-blueprint-grid/SKILL.md": blueprintGrid,
  "background-blurred-photo/SKILL.md": blurredPhoto,
  "background-cloud-sky/SKILL.md": cloudSky,
  "background-contour-lines/SKILL.md": contourLines,
  "background-design/RECIPES.md": recipes,
  "background-design/SKILL.md": design,
  "background-dithered-image/SKILL.md": ditheredImage,
  "background-felt/SKILL.md": felt,
  "background-fluted-glass/SKILL.md": flutedGlass,
  "background-grainy-gradient/SKILL.md": grainyGradient,
  "background-grass-texture/SKILL.md": grassTexture,
  "background-halftone/SKILL.md": halftone,
  "background-impressionist-painting/SKILL.md": impressionistPainting,
  "background-iridescent-shapes/SKILL.md": iridescentShapes,
  "background-lens-distortion/SKILL.md": lensDistortion,
  "background-paper-texture/SKILL.md": paperTexture,
  "background-pixel-mosaic/SKILL.md": pixelMosaic,
  "background-single-hue-landscape/SKILL.md": singleHueLandscape,
  "background-speckled-graphite/SKILL.md": speckledGraphite,
  "background-square-dot-grid/SKILL.md": squareDotGrid,
  "background-stippled-gradient/SKILL.md": stippledGradient,
  "background-thermal-gradient/SKILL.md": thermalGradient,
  "background-water-ripples/SKILL.md": waterRipples,
}

const images = {
  "background-blurred-photo/art.webp": blurredPhotoImage,
  "background-impressionist-painting/art.webp": impressionistPaintingImage,
}

// Bun exposes the embedded file path. Vite inlines these small assets in the Node bundle.
function imageBytes(source: string) {
  const prefix = "data:image/webp;base64,"
  return source.startsWith(prefix) ? Buffer.from(source.slice(prefix.length), "base64") : fs.readFileSync(source)
}

// The bundled assets are available with or without a source checkout.
// Preserve user files and retry an interrupted install on the next launch.
export function seedBackgrounds(directory: string) {
  const marker = path.join(directory, ".background-skills-v1")
  if (fs.existsSync(marker)) return
  const root = path.join(directory, "skills")
  for (const [file, content] of Object.entries(files)) write(file, content)
  for (const [file, source] of Object.entries(images)) write(file, () => imageBytes(source))
  fs.writeFileSync(marker, "")

  function write(file: string, content: string | (() => Buffer)) {
    const target = path.join(root, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    try {
      fs.writeFileSync(target, typeof content === "string" ? content : content(), { flag: "wx" })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }
  }
}
