import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import asciiPixels from "../../../.opencode/skills/background-ascii-pixels/SKILL.md" with { type: "text" }
import blueprintGrid from "../../../.opencode/skills/background-blueprint-grid/SKILL.md" with { type: "text" }
import blurredPhoto from "../../../.opencode/skills/background-blurred-photo/SKILL.md" with { type: "text" }
import blurredPhotoImage from "../../../.opencode/skills/background-blurred-photo/art.webp" with { type: "file" }
import cloudSky from "../../../.opencode/skills/background-cloud-sky/SKILL.md" with { type: "text" }
import contourLines from "../../../.opencode/skills/background-contour-lines/SKILL.md" with { type: "text" }
import life from "../../../.opencode/skills/background-design/life.js" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import qa from "../../../.opencode/skills/background-design/qa.mjs" with { type: "text" }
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
import cornersSpacing from "../../../.opencode/skills/corners-spacing/SKILL.md" with { type: "text" }
import cornersSpacingConcentricCheck from "../../../.opencode/skills/corners-spacing/concentric_check.js" with { type: "text" }
import depthLight from "../../../.opencode/skills/depth-light/SKILL.md" with { type: "text" }
import depthLightDepthCheck from "../../../.opencode/skills/depth-light/depth_check.js" with { type: "text" }
import designRules from "../../../.opencode/skills/design-rules/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import designRulesRun from "../../../.opencode/skills/design-rules/run.mjs" with { type: "text" }
import honestCommerce from "../../../.opencode/skills/honest-commerce/SKILL.md" with { type: "text" }
import honestCommerceCommerceCheck from "../../../.opencode/skills/honest-commerce/commerce_check.js" with { type: "text" }
import oklchColour from "../../../.opencode/skills/oklch-colour/SKILL.md" with { type: "text" }
import oklchColourOklchCheck from "../../../.opencode/skills/oklch-colour/oklch_check.py" with { type: "text" }
import saasFlows from "../../../.opencode/skills/saas-flows/SKILL.md" with { type: "text" }
import typography from "../../../.opencode/skills/typography/SKILL.md" with { type: "text" }
import typographyTypeCheck from "../../../.opencode/skills/typography/type_check.js" with { type: "text" }
import uiMotion from "../../../.opencode/skills/ui-motion/SKILL.md" with { type: "text" }
import uiMotionMotionCheck from "../../../.opencode/skills/ui-motion/motion_check.js" with { type: "text" }
import uiMotionSpring from "../../../.opencode/skills/ui-motion/spring.js" with { type: "text" }
import uiStates from "../../../.opencode/skills/ui-states/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import uiStatesStatesHarness from "../../../.opencode/skills/ui-states/states_harness.mjs" with { type: "text" }
import uxLaws from "../../../.opencode/skills/ux-laws/SKILL.md" with { type: "text" }
import uxLawsUxCheck from "../../../.opencode/skills/ux-laws/ux_check.js" with { type: "text" }
import frontendDesign from "../../../.opencode/skills/frontend-design/SKILL.md" with { type: "text" }
import frontendDesignLicense from "../../../.opencode/skills/frontend-design/LICENSE.txt" with { type: "text" }

const files = {
  "background-ascii-pixels/SKILL.md": asciiPixels,
  "background-blueprint-grid/SKILL.md": blueprintGrid,
  "background-blurred-photo/SKILL.md": blurredPhoto,
  "background-cloud-sky/SKILL.md": cloudSky,
  "background-contour-lines/SKILL.md": contourLines,
  "background-design/RECIPES.md": recipes,
  "background-design/life.js": life,
  "background-design/qa.mjs": qa,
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
  "frontend-design/SKILL.md": frontendDesign,
  "frontend-design/LICENSE.txt": frontendDesignLicense,
  "corners-spacing/SKILL.md": cornersSpacing,
  "corners-spacing/concentric_check.js": cornersSpacingConcentricCheck,
  "depth-light/SKILL.md": depthLight,
  "depth-light/depth_check.js": depthLightDepthCheck,
  "design-rules/SKILL.md": designRules,
  "design-rules/run.mjs": designRulesRun,
  "honest-commerce/SKILL.md": honestCommerce,
  "honest-commerce/commerce_check.js": honestCommerceCommerceCheck,
  "oklch-colour/SKILL.md": oklchColour,
  "oklch-colour/oklch_check.py": oklchColourOklchCheck,
  "saas-flows/SKILL.md": saasFlows,
  "typography/SKILL.md": typography,
  "typography/type_check.js": typographyTypeCheck,
  "ui-motion/SKILL.md": uiMotion,
  "ui-motion/motion_check.js": uiMotionMotionCheck,
  "ui-motion/spring.js": uiMotionSpring,
  "ui-states/SKILL.md": uiStates,
  "ui-states/states_harness.mjs": uiStatesStatesHarness,
  "ux-laws/SKILL.md": uxLaws,
  "ux-laws/ux_check.js": uxLawsUxCheck,
}

// sha256 of every file version 1 shipped. Version 2 replaces a file only while it still has exactly that content,
// so a still v1 recipe becomes the living one and a recipe the user edited is left alone.
const v1 = new Set(
  "05937ec36732fe822b16d36212f562e560ac0462f8a40f564c07e7b99eb55980 0a0e97d74e9563ac80ee41b97008d7671cb5544451e005acc6f30815b6bcc12a 219b352bf4eabcee04cca259d8f64dc28eb415e625444a77979f7c824190e07b 24a2e28d8ac3516ddb6b113dc2c9db1dee78da16ab257407b1692cb939701d9c 2693b896be001049a495c867683462909322adb81bf30b6df43157cc9e83d95a 3a2152d780ccaed65f93879b14ea38b46cfe5c1c0cceef8304c531160bc151e9 3b0e3b44393d04348a016c380f1a68487ab12bfe0c68af9eb1bbe25068d02720 3c9ab7e4f23076e653d3aee4168bcbcdfe02a15e003587e2da11e976e5eb7224 41d7d1413ffaa86c520666ce6b1bb505afb6c2c483236622c2c10e671a92eb66 5b89640e0feec18aa95ba1f3e19c081123c52176b0547bb43c692a5a5f7930f2 79442e4a2e8c6f8b2aece7ad86f07a75c5b1879d424749c26d81f42aad93a857 8774f940f40bda18c83a154edd0dd36a568a354bea698a5dcb165662bfbda3b3 8eb0c57a00671f2fc57705d250b8c91fc92edef625cd08400cd68d5dbf2a3b1a 90680b2a9b9d338c0f864230103ddd72017dcbe3f162bf8ad7e4f9ce99a6fc5e a550bd4d230128fa9c78ac245b046a21ed1e07bd372ccac74774baccc82cbf01 c071e60e87e1f20d07ff5945e3d792b00c6157d2fd0b3ca28c10d9166531507e c3d1ab026251c95e0c415edda00faee368199b78f7836a0b1a3d11fd4ea0d2fc c59e625da8a5934d456c16b5c8444112b8c2ddda502534a14f14be217007c810 c696477875c66a3c351921b3033fb9e005b7d4a0ea41aa248a61d48d9dc3afd6 c7f293f16be67d745dc9f4b1b5fc5ec593b661d7bafa1d3c0a768b396f6283b9 d31f4b2d86592a8dc86f1ac51069f19d142ec9d94d8fad4af987f4e1f3e2dc9b e16dde49d3f77e744f3c8f3debb87c69f8f50167c6ec3a6a762e76d09a5b6f28 ef519a71d04c1c5b6eac9226b021960e9cd37c66bbf0ff0921e3e399a80e4701 f8b364faf6a561482b98746dab6af2de791927cc9055dd49016b4bc319474af7".split(" "),
)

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
  const marker = path.join(directory, ".design-skills-v2")
  if (fs.existsSync(marker)) return
  const root = path.join(directory, "skills")
  for (const [file, content] of Object.entries(files)) write(file, content)
  for (const [file, source] of Object.entries(images)) write(file, () => imageBytes(source))
  fs.writeFileSync(marker, "")

  function write(file: string, content: string | (() => Buffer)) {
    const target = path.join(root, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (typeof content === "string" && fs.existsSync(target) && v1.has(sha256(fs.readFileSync(target)))) fs.rmSync(target)
    try {
      fs.writeFileSync(target, typeof content === "string" ? content : content(), { flag: "wx" })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
    }
  }
}

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex")
}
