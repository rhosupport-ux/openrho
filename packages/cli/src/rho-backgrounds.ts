import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import asciiPixels from "../../../.openrho/skills/background-ascii-pixels/SKILL.md" with { type: "text" }
import blueprintGrid from "../../../.openrho/skills/background-blueprint-grid/SKILL.md" with { type: "text" }
import blurredPhoto from "../../../.openrho/skills/background-blurred-photo/SKILL.md" with { type: "text" }
import blurredPhotoImage from "../../../.openrho/skills/background-blurred-photo/art.webp" with { type: "file" }
import cloudSky from "../../../.openrho/skills/background-cloud-sky/SKILL.md" with { type: "text" }
import contourLines from "../../../.openrho/skills/background-contour-lines/SKILL.md" with { type: "text" }
import life from "../../../.openrho/skills/background-design/life.js" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import qa from "../../../.openrho/skills/background-design/qa.mjs" with { type: "text" }
import recipes from "../../../.openrho/skills/background-design/RECIPES.md" with { type: "text" }
import design from "../../../.openrho/skills/background-design/SKILL.md" with { type: "text" }
import ditheredImage from "../../../.openrho/skills/background-dithered-image/SKILL.md" with { type: "text" }
import felt from "../../../.openrho/skills/background-felt/SKILL.md" with { type: "text" }
import flutedGlass from "../../../.openrho/skills/background-fluted-glass/SKILL.md" with { type: "text" }
import grainyGradient from "../../../.openrho/skills/background-grainy-gradient/SKILL.md" with { type: "text" }
import grassTexture from "../../../.openrho/skills/background-grass-texture/SKILL.md" with { type: "text" }
import halftone from "../../../.openrho/skills/background-halftone/SKILL.md" with { type: "text" }
import impressionistPainting from "../../../.openrho/skills/background-impressionist-painting/SKILL.md" with { type: "text" }
import impressionistPaintingImage from "../../../.openrho/skills/background-impressionist-painting/art.webp" with { type: "file" }
import iridescentShapes from "../../../.openrho/skills/background-iridescent-shapes/SKILL.md" with { type: "text" }
import lensDistortion from "../../../.openrho/skills/background-lens-distortion/SKILL.md" with { type: "text" }
import paperTexture from "../../../.openrho/skills/background-paper-texture/SKILL.md" with { type: "text" }
import pixelMosaic from "../../../.openrho/skills/background-pixel-mosaic/SKILL.md" with { type: "text" }
import singleHueLandscape from "../../../.openrho/skills/background-single-hue-landscape/SKILL.md" with { type: "text" }
import speckledGraphite from "../../../.openrho/skills/background-speckled-graphite/SKILL.md" with { type: "text" }
import squareDotGrid from "../../../.openrho/skills/background-square-dot-grid/SKILL.md" with { type: "text" }
import stippledGradient from "../../../.openrho/skills/background-stippled-gradient/SKILL.md" with { type: "text" }
import thermalGradient from "../../../.openrho/skills/background-thermal-gradient/SKILL.md" with { type: "text" }
import waterRipples from "../../../.openrho/skills/background-water-ripples/SKILL.md" with { type: "text" }
import webResearch from "../../../.openrho/skills/web-research/SKILL.md" with { type: "text" }
import webResearchCheck from "../../../.openrho/skills/web-research/check.md" with { type: "text" }
import whiteboard from "../../../.openrho/skills/whiteboard/SKILL.md" with { type: "text" }
import shapeIt from "../../../.openrho/skills/shape-it/SKILL.md" with { type: "text" }
import makeAPicture from "../../../.openrho/skills/make-a-picture/SKILL.md" with { type: "text" }
import readAPicture from "../../../.openrho/skills/read-a-picture/SKILL.md" with { type: "text" }
import writeDownAudio from "../../../.openrho/skills/write-down-audio/SKILL.md" with { type: "text" }
import pickAVoice from "../../../.openrho/skills/pick-a-voice/SKILL.md" with { type: "text" }
import answerAReview from "../../../.openrho/skills/answer-a-review/SKILL.md" with { type: "text" }
import orderAServer from "../../../.openrho/skills/order-a-server/SKILL.md" with { type: "text" }
import cornersSpacing from "../../../.openrho/skills/corners-spacing/SKILL.md" with { type: "text" }
import cornersSpacingConcentricCheck from "../../../.openrho/skills/corners-spacing/concentric_check.js" with { type: "text" }
import depthLight from "../../../.openrho/skills/depth-light/SKILL.md" with { type: "text" }
import depthLightDepthCheck from "../../../.openrho/skills/depth-light/depth_check.js" with { type: "text" }
import designRules from "../../../.openrho/skills/design-rules/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import designRulesRun from "../../../.openrho/skills/design-rules/run.mjs" with { type: "text" }
import honestCommerce from "../../../.openrho/skills/honest-commerce/SKILL.md" with { type: "text" }
import honestCommerceCommerceCheck from "../../../.openrho/skills/honest-commerce/commerce_check.js" with { type: "text" }
import oklchColour from "../../../.openrho/skills/oklch-colour/SKILL.md" with { type: "text" }
import oklchColourOklchCheck from "../../../.openrho/skills/oklch-colour/oklch_check.py" with { type: "text" }
import saasFlows from "../../../.openrho/skills/saas-flows/SKILL.md" with { type: "text" }
import typography from "../../../.openrho/skills/typography/SKILL.md" with { type: "text" }
import typographyTypeCheck from "../../../.openrho/skills/typography/type_check.js" with { type: "text" }
import uiMotion from "../../../.openrho/skills/ui-motion/SKILL.md" with { type: "text" }
import uiMotionMotionCheck from "../../../.openrho/skills/ui-motion/motion_check.js" with { type: "text" }
import uiMotionSpring from "../../../.openrho/skills/ui-motion/spring.js" with { type: "text" }
import uiStates from "../../../.openrho/skills/ui-states/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import uiStatesStatesHarness from "../../../.openrho/skills/ui-states/states_harness.mjs" with { type: "text" }
import uxLaws from "../../../.openrho/skills/ux-laws/SKILL.md" with { type: "text" }
import uxLawsUxCheck from "../../../.openrho/skills/ux-laws/ux_check.js" with { type: "text" }
import frontendDesign from "../../../.openrho/skills/frontend-design/SKILL.md" with { type: "text" }
import frontendDesignLicense from "../../../.openrho/skills/frontend-design/LICENSE.txt" with { type: "text" }
import backgroundAsciiPixelsFile from "../../../.openrho/skills/background-ascii-pixels/background.js" with { type: "text" }
import backgroundBlueprintGridFile from "../../../.openrho/skills/background-blueprint-grid/background.js" with { type: "text" }
import backgroundBlurredPhotoFile from "../../../.openrho/skills/background-blurred-photo/background.js" with { type: "text" }
import backgroundCloudSkyFile from "../../../.openrho/skills/background-cloud-sky/background.js" with { type: "text" }
import backgroundContourLinesFile from "../../../.openrho/skills/background-contour-lines/background.js" with { type: "text" }
import backgroundDitheredImageFile from "../../../.openrho/skills/background-dithered-image/background.js" with { type: "text" }
import backgroundFeltFile from "../../../.openrho/skills/background-felt/background.js" with { type: "text" }
import backgroundFlutedGlassFile from "../../../.openrho/skills/background-fluted-glass/background.js" with { type: "text" }
import backgroundGrainyGradientFile from "../../../.openrho/skills/background-grainy-gradient/background.js" with { type: "text" }
import backgroundGrassTextureFile from "../../../.openrho/skills/background-grass-texture/background.js" with { type: "text" }
import backgroundHalftoneFile from "../../../.openrho/skills/background-halftone/background.js" with { type: "text" }
import backgroundImpressionistPaintingFile from "../../../.openrho/skills/background-impressionist-painting/background.js" with { type: "text" }
import backgroundIridescentShapesFile from "../../../.openrho/skills/background-iridescent-shapes/background.js" with { type: "text" }
import backgroundLensDistortionFile from "../../../.openrho/skills/background-lens-distortion/background.js" with { type: "text" }
import backgroundPaperTextureFile from "../../../.openrho/skills/background-paper-texture/background.js" with { type: "text" }
import backgroundPixelMosaicFile from "../../../.openrho/skills/background-pixel-mosaic/background.js" with { type: "text" }
import backgroundSingleHueLandscapeFile from "../../../.openrho/skills/background-single-hue-landscape/background.js" with { type: "text" }
import backgroundSpeckledGraphiteFile from "../../../.openrho/skills/background-speckled-graphite/background.js" with { type: "text" }
import backgroundSquareDotGridFile from "../../../.openrho/skills/background-square-dot-grid/background.js" with { type: "text" }
import backgroundStippledGradientFile from "../../../.openrho/skills/background-stippled-gradient/background.js" with { type: "text" }
import backgroundThermalGradientFile from "../../../.openrho/skills/background-thermal-gradient/background.js" with { type: "text" }
import backgroundWaterRipplesFile from "../../../.openrho/skills/background-water-ripples/background.js" with { type: "text" }
import cornersSpacingFull from "../../../.openrho/skills/corners-spacing/FULL.md" with { type: "text" }
import depthLightFull from "../../../.openrho/skills/depth-light/FULL.md" with { type: "text" }
import honestCommerceFull from "../../../.openrho/skills/honest-commerce/FULL.md" with { type: "text" }
import oklchColourFull from "../../../.openrho/skills/oklch-colour/FULL.md" with { type: "text" }
import saasFlowsFull from "../../../.openrho/skills/saas-flows/FULL.md" with { type: "text" }
import typographyFull from "../../../.openrho/skills/typography/FULL.md" with { type: "text" }
import uiMotionFull from "../../../.openrho/skills/ui-motion/FULL.md" with { type: "text" }
import uiStatesFull from "../../../.openrho/skills/ui-states/FULL.md" with { type: "text" }
import uxLawsFull from "../../../.openrho/skills/ux-laws/FULL.md" with { type: "text" }
import shaperhoFaster from "../../../.openrho/skills/shaperho-faster/SKILL.md" with { type: "text" }
import shaperhoFigure from "../../../.openrho/skills/shaperho-figure/SKILL.md" with { type: "text" }
import shaperhoKit from "../../../.openrho/skills/shaperho-kit/SKILL.md" with { type: "text" }
import shaperhoMatchPicture from "../../../.openrho/skills/shaperho-match-picture/SKILL.md" with { type: "text" }
import shaperhoMeasuredPart from "../../../.openrho/skills/shaperho-measured-part/SKILL.md" with { type: "text" }
import shaperhoExamples from "../../../.openrho/skills/shaperho-measured-part/examples.md" with { type: "text" }
import shaperhoMoving from "../../../.openrho/skills/shaperho-moving/SKILL.md" with { type: "text" }
import shaperhoPersonalise from "../../../.openrho/skills/shaperho-personalise/SKILL.md" with { type: "text" }
import shaperhoReady from "../../../.openrho/skills/shaperho-print-ready/SKILL.md" with { type: "text" }
import shaperhoStrong from "../../../.openrho/skills/shaperho-strong/SKILL.md" with { type: "text" }
import shaperhoSurface from "../../../.openrho/skills/shaperho-surface/SKILL.md" with { type: "text" }
import shaperhoWires from "../../../.openrho/skills/shaperho-wires/SKILL.md" with { type: "text" }
import showTheThing from "../../../.openrho/skills/show-the-thing/SKILL.md" with { type: "text" }
import styleRaw from "../../../.openrho/skills/style-raw/SKILL.md" with { type: "text" }
import styleRawLicense from "../../../.openrho/skills/style-raw/LICENSE.txt" with { type: "text" }
import styleQuiet from "../../../.openrho/skills/style-quiet/SKILL.md" with { type: "text" }
import styleQuietLicense from "../../../.openrho/skills/style-quiet/LICENSE.txt" with { type: "text" }
import styleRich from "../../../.openrho/skills/style-rich/SKILL.md" with { type: "text" }
import styleRichLicense from "../../../.openrho/skills/style-rich/LICENSE.txt" with { type: "text" }
import redesign from "../../../.openrho/skills/redesign/SKILL.md" with { type: "text" }
import redesignLicense from "../../../.openrho/skills/redesign/LICENSE.txt" with { type: "text" }
import bottomSheet from "../../../.openrho/skills/bottom-sheet-system/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import bottomSheetDecideRelease from "../../../.openrho/skills/bottom-sheet-system/reference/decide-release.js" with { type: "text" }
import bottomSheetRecipes from "../../../.openrho/skills/bottom-sheet-system/reference/recipes.md" with { type: "text" }
import bottomSheetSources from "../../../.openrho/skills/bottom-sheet-system/reference/sources.md" with { type: "text" }
import bottomSheetTokens from "../../../.openrho/skills/bottom-sheet-system/reference/tokens.css" with { type: "text" }
import designStudy from "../../../.openrho/skills/design-study/SKILL.md" with { type: "text" }
import designStudyCapture from "../../../.openrho/skills/design-study/tools/capture.js" with { type: "text" }
import designStudyClickin from "../../../.openrho/skills/design-study/tools/clickin.js" with { type: "text" }
import designStudyClicks from "../../../.openrho/skills/design-study/tools/clicks.js" with { type: "text" }
import designStudyFindsel from "../../../.openrho/skills/design-study/tools/findsel.js" with { type: "text" }
import designStudyHoverall from "../../../.openrho/skills/design-study/tools/hoverall.js" with { type: "text" }
import designStudyProbe from "../../../.openrho/skills/design-study/tools/probe.js" with { type: "text" }
import uiMotionDetails from "../../../.openrho/skills/ui-motion/DETAILS.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import uiMotionDetailsScript from "../../../.openrho/skills/ui-motion/details.js" with { type: "text" }
import uiMotionDetailsStyle from "../../../.openrho/skills/ui-motion/details.css" with { type: "text" }
import make3d from "../../../.openrho/skills/make-it-3d/SKILL.md" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dStart from "../../../.openrho/skills/make-it-3d/start.mjs" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dLook from "../../../.openrho/skills/make-it-3d/look.mjs" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dPack from "../../../.openrho/skills/make-it-3d/pack.mjs" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dStage from "../../../.openrho/skills/make-it-3d/kits/stage.js" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dGround from "../../../.openrho/skills/make-it-3d/kits/ground.js" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dPlayer from "../../../.openrho/skills/make-it-3d/kits/player.js" with { type: "text" }
// @ts-expect-error Imported as text; TypeScript only sees the script.
import make3dMoves from "../../../.openrho/skills/make-it-3d/kits/moves.js" with { type: "text" }

const files = {
  "style-raw/SKILL.md": styleRaw,
  "style-raw/LICENSE.txt": styleRawLicense,
  "style-quiet/SKILL.md": styleQuiet,
  "style-quiet/LICENSE.txt": styleQuietLicense,
  "style-rich/SKILL.md": styleRich,
  "style-rich/LICENSE.txt": styleRichLicense,
  "redesign/SKILL.md": redesign,
  "redesign/LICENSE.txt": redesignLicense,
  "show-the-thing/SKILL.md": showTheThing,
  "background-ascii-pixels/background.js": backgroundAsciiPixelsFile,
  "background-blueprint-grid/background.js": backgroundBlueprintGridFile,
  "background-blurred-photo/background.js": backgroundBlurredPhotoFile,
  "background-cloud-sky/background.js": backgroundCloudSkyFile,
  "background-contour-lines/background.js": backgroundContourLinesFile,
  "background-dithered-image/background.js": backgroundDitheredImageFile,
  "background-felt/background.js": backgroundFeltFile,
  "background-fluted-glass/background.js": backgroundFlutedGlassFile,
  "background-grainy-gradient/background.js": backgroundGrainyGradientFile,
  "background-grass-texture/background.js": backgroundGrassTextureFile,
  "background-halftone/background.js": backgroundHalftoneFile,
  "background-impressionist-painting/background.js": backgroundImpressionistPaintingFile,
  "background-iridescent-shapes/background.js": backgroundIridescentShapesFile,
  "background-lens-distortion/background.js": backgroundLensDistortionFile,
  "background-paper-texture/background.js": backgroundPaperTextureFile,
  "background-pixel-mosaic/background.js": backgroundPixelMosaicFile,
  "background-single-hue-landscape/background.js": backgroundSingleHueLandscapeFile,
  "background-speckled-graphite/background.js": backgroundSpeckledGraphiteFile,
  "background-square-dot-grid/background.js": backgroundSquareDotGridFile,
  "background-stippled-gradient/background.js": backgroundStippledGradientFile,
  "background-thermal-gradient/background.js": backgroundThermalGradientFile,
  "background-water-ripples/background.js": backgroundWaterRipplesFile,
  "corners-spacing/FULL.md": cornersSpacingFull,
  "depth-light/FULL.md": depthLightFull,
  "honest-commerce/FULL.md": honestCommerceFull,
  "oklch-colour/FULL.md": oklchColourFull,
  "saas-flows/FULL.md": saasFlowsFull,
  "typography/FULL.md": typographyFull,
  "ui-motion/FULL.md": uiMotionFull,
  "ui-states/FULL.md": uiStatesFull,
  "ux-laws/FULL.md": uxLawsFull,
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
  "bottom-sheet-system/SKILL.md": bottomSheet,
  "bottom-sheet-system/reference/decide-release.js": bottomSheetDecideRelease,
  "bottom-sheet-system/reference/recipes.md": bottomSheetRecipes,
  "bottom-sheet-system/reference/sources.md": bottomSheetSources,
  "bottom-sheet-system/reference/tokens.css": bottomSheetTokens,
  "design-study/SKILL.md": designStudy,
  "design-study/tools/capture.js": designStudyCapture,
  "design-study/tools/clickin.js": designStudyClickin,
  "design-study/tools/clicks.js": designStudyClicks,
  "design-study/tools/findsel.js": designStudyFindsel,
  "design-study/tools/hoverall.js": designStudyHoverall,
  "design-study/tools/probe.js": designStudyProbe,
  "ui-motion/DETAILS.md": uiMotionDetails,
  "ui-motion/details.js": uiMotionDetailsScript,
  "ui-motion/details.css": uiMotionDetailsStyle,
  "web-research/SKILL.md": webResearch,
  "web-research/check.md": webResearchCheck,
  "whiteboard/SKILL.md": whiteboard,
  "shape-it/SKILL.md": shapeIt,
  "make-a-picture/SKILL.md": makeAPicture,
  "read-a-picture/SKILL.md": readAPicture,
  "write-down-audio/SKILL.md": writeDownAudio,
  "pick-a-voice/SKILL.md": pickAVoice,
  "answer-a-review/SKILL.md": answerAReview,
  "order-a-server/SKILL.md": orderAServer,
  "make-it-3d/SKILL.md": make3d,
  "make-it-3d/start.mjs": make3dStart,
  "make-it-3d/look.mjs": make3dLook,
  "make-it-3d/pack.mjs": make3dPack,
  "make-it-3d/kits/stage.js": make3dStage,
  "make-it-3d/kits/ground.js": make3dGround,
  "make-it-3d/kits/player.js": make3dPlayer,
  "make-it-3d/kits/moves.js": make3dMoves,
  // What makes the ShapeRho connector useful: how a thing is built that fits, holds and prints.
  "shaperho-print-ready/SKILL.md": shaperhoReady,
  "shaperho-measured-part/SKILL.md": shaperhoMeasuredPart,
  "shaperho-measured-part/examples.md": shaperhoExamples,
  "shaperho-figure/SKILL.md": shaperhoFigure,
  "shaperho-personalise/SKILL.md": shaperhoPersonalise,
  "shaperho-surface/SKILL.md": shaperhoSurface,
  "shaperho-moving/SKILL.md": shaperhoMoving,
  "shaperho-wires/SKILL.md": shaperhoWires,
  "shaperho-strong/SKILL.md": shaperhoStrong,
  "shaperho-kit/SKILL.md": shaperhoKit,
  "shaperho-faster/SKILL.md": shaperhoFaster,
  "shaperho-match-picture/SKILL.md": shaperhoMatchPicture,
}

// sha256 of every file versions 1 to 3 shipped that a later one changed. A newer version replaces a file only while it
// still has exactly that content, so a recipe the user edited is left alone.
const shipped = new Set(
  "00de1d46fa68bc32498b9f73caae7c8ee5b4316d04fc9b6cfee22dd410ad9ffa 05937ec36732fe822b16d36212f562e560ac0462f8a40f564c07e7b99eb55980 05dbcb88e4cd85700bb984a27e0e678f00b3369f19fb619af39bde4a4bdbdc2b 0a0e97d74e9563ac80ee41b97008d7671cb5544451e005acc6f30815b6bcc12a 1583950c982b75dbd05d22d31f9c312f7da330e0e2021d76706a6cd6b1346d7f 1ebbdfdbc00d3e68a46b85af0cbb79321df2520ec2da339f711e6465c74711c5 219b352bf4eabcee04cca259d8f64dc28eb415e625444a77979f7c824190e07b 24a2e28d8ac3516ddb6b113dc2c9db1dee78da16ab257407b1692cb939701d9c 2693b896be001049a495c867683462909322adb81bf30b6df43157cc9e83d95a 328227a572ff7ea6f5edc25fb4181074d404206b05700e4fa3e0ff16ceed6a31 3a2152d780ccaed65f93879b14ea38b46cfe5c1c0cceef8304c531160bc151e9 3a83ccb9e2dabe6e35a004af572b2ac1039578a25906729cf8cf18420ca41b4f 3b0e3b44393d04348a016c380f1a68487ab12bfe0c68af9eb1bbe25068d02720 3ba48d17d31963c899ed44ea67011619bc2248086ec9ff9cf1588d5f2ca37872 3c9ab7e4f23076e653d3aee4168bcbcdfe02a15e003587e2da11e976e5eb7224 41d7d1413ffaa86c520666ce6b1bb505afb6c2c483236622c2c10e671a92eb66 4a79b7654cec3964b40aee446faf20fa84147fbf3c69c12e1c7eda86a03fbc86 500a227cf82f5c922adb7c176ab44e4ce0a3e4e43e780357435f7f20846b0316 50311241a33ae9f13b753e5bc231b2b208e817a860f40a07d101ef2f8969c684 5b89640e0feec18aa95ba1f3e19c081123c52176b0547bb43c692a5a5f7930f2 5bb47ec4a45696cc8cfda9b8d15c6a338e0c6ffe8b3595b41f36aee41d4f5d27 6edd951aaab4965898a67b93c245ca3578215fd1d48aa9e8e0b1dcdb7f9a473b 708ad1b69666c15231a3636e7bdbf14ff89278fbc0c868d7a16ddcc0ef05a015 79442e4a2e8c6f8b2aece7ad86f07a75c5b1879d424749c26d81f42aad93a857 84c0bb0f4da3d0091c36178f91b88b913b2af045add777ef931a9c9e399910a4 8774f940f40bda18c83a154edd0dd36a568a354bea698a5dcb165662bfbda3b3 8bc64435163a119c3aa99d23e47cb6fe7ae444b180a6e81f74447713c758e536 8c599675a3d250f2401807b939404a987279fe394b81ce22574836558b107683 8d49831105c072483547a21d613651cee98a1d907d5b212e97a5a6efb58a9f61 8eb0c57a00671f2fc57705d250b8c91fc92edef625cd08400cd68d5dbf2a3b1a 90680b2a9b9d338c0f864230103ddd72017dcbe3f162bf8ad7e4f9ce99a6fc5e 996754ab9cb63ceb49fc01b467f4205662f56b03c108ec0d4e80e7a941db8503 999730c4c1c454de60e0720cfb1a2db4d40ee081d69da105f9a72ca5ae6291d7 a22790dda253cb124313201fa735596e5c5c2b8046478c0c8c4f7aec7c7155bb a3a9aac2f9909c9ac02f79983e58091caa543a2157a25cf63b1472fa2e41b225 a42971b183a267f6731b5232f957db29533fa49ace646d0b0494e09404a51d19 a550bd4d230128fa9c78ac245b046a21ed1e07bd372ccac74774baccc82cbf01 a6db9c3bff880ba7a250ec9267e008444bc0b7b90ea1eaffbf93c7ee522a54e0 a71f32863f4f9ddf86314d7e46dff50d2d6a43996c7a6f6bd2861624e8cfe60d a920c3f0231600cf45a54e89a0d7f7d987c1f5f98cf88d8381833581ba24323a adc40260f22d58e4089fbf9d27a626673b07b360766f099912bea2f76e53cf3d c071e60e87e1f20d07ff5945e3d792b00c6157d2fd0b3ca28c10d9166531507e c3d1ab026251c95e0c415edda00faee368199b78f7836a0b1a3d11fd4ea0d2fc c4745c2ebf404fa0c40a00a34d62453ccf00dd68541ffbed1ce7601ddb9fbcfa c59e625da8a5934d456c16b5c8444112b8c2ddda502534a14f14be217007c810 c696477875c66a3c351921b3033fb9e005b7d4a0ea41aa248a61d48d9dc3afd6 c7f293f16be67d745dc9f4b1b5fc5ec593b661d7bafa1d3c0a768b396f6283b9 d31808ee58ac3946b353ef80e063be0e1d0a68f9d43a3d0c3b4f99e21bff1f78 d31f4b2d86592a8dc86f1ac51069f19d142ec9d94d8fad4af987f4e1f3e2dc9b deaa6e311f5ef94c8b12101f76f333a6f56bc4c02dddb454e0bc46b8bbbc0c0c e16dde49d3f77e744f3c8f3debb87c69f8f50167c6ec3a6a762e76d09a5b6f28 e6a62b9306fee4ec012b9487f4519c487f089680f10a787e32e25d1ac195b05b ec87dc6e1b69c605352bdee6874752ad2ee96990794d2cc5b356a4586b1240dd ef519a71d04c1c5b6eac9226b021960e9cd37c66bbf0ff0921e3e399a80e4701 f8b364faf6a561482b98746dab6af2de791927cc9055dd49016b4bc319474af7 f8d49c7385ab791b74a076f1690602d8243ed761ab73370875ecc1a7f5d29947 fb9e4a7082b517d892e7e8de9a7005d9614ae0b23c3b89276d70ae9e7dd8c496 01f005e21baa0dd72f44a3600db69f0cab1b8e1d2cad9927c01af9fe61e75570 051bc84bd5c76be11bd74416725ca1dbab7351f950b845858cd4a13e3768598f 056b0d470453192d8fae9f7a113e7a5c0d97009ddf9ba3d66e9469e9498c75da 29141a324abad883ef50003fdac84edf48e853985155d9a59dbafe3e3a2373a3 2c429c21c9c38c68c604f8c90cd8a864b5d38fd2ca455a9c5df7430b61f32e1e 2cf0ce0988bc109955f39d534fe5daa6321bafae67da15f915cd5d8b8e2333bb 55d5080ec37232c3d5a4ca0551ac28258452b5a8174e2da13c6f4c6291c5880c 775debb3f5536b5efb92eff662e6cbb2e4d8a085be87987b969bb4b55e8c36e1 9d7eab0a43202ea324e327c111c86cf8cbe4ad99d80d5e568d0eb373b4531305 bb363c11e69f221da06a3f6110c41dbb9a5f7f5a40856b9703124be1567c2b57 c9c106d082635ebaa57f571fcf9763b3ff82f4c3f6eb72a592e0a63369e1ac9b cb92897405d843cce469ab3891560285594ba6de381815c45eb2d2c90b93c004 ceaaa2e4b32847130addc2b89bdf9fc1c4d992dd1e0033c3d1c3409b92a9a7eb d44ee150fbed6d0e367f7aa4a218700a04fc0da0d9d0e1794ca030567f93cd5b dbd66b19ef85b154956e89df3293770154fd73f1833a20e69caa558982720440 f6d3915393f63ea4d03619ac8537796b6b7e1401f5166e68f05c54ca0fc9e5f7".split(
    " ",
  ),
)

// The skills each version adds. Of the older ones, an earlier install only updates those the person still has.
const added: Readonly<Record<number, readonly string[]>> = {
  4: ["bottom-sheet-system", "design-study", "web-research"],
  5: ["make-a-picture", "read-a-picture", "write-down-audio", "pick-a-voice", "answer-a-review", "order-a-server"],
  6: [
    "shaperho-faster",
    "shaperho-figure",
    "shaperho-kit",
    "shaperho-match-picture",
    "shaperho-measured-part",
    "shaperho-moving",
    "shaperho-personalise",
    "shaperho-print-ready",
    "shaperho-strong",
    "shaperho-surface",
    "shaperho-wires",
    "whiteboard",
  ],
  7: ["shape-it"],
  8: ["make-it-3d"],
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
  const marker = path.join(directory, ".design-skills-v8")
  if (fs.existsSync(marker)) return
  const root = path.join(directory, "skills")
  // Every build that wrote a marker is a starting point: an install that already ran the v5 batch still needs the
  // skills of later batches.
  const from = [7, 6, 5, 4, 3].find((version) => fs.existsSync(path.join(directory, `.design-skills-v${version}`)))
  const updating = from !== undefined
  const fresh = new Set(
    Object.entries(added).flatMap(([version, names]) => (Number(version) > (from ?? 0) ? names : [])),
  )
  const kept = updating && fs.existsSync(root) ? new Set(fs.readdirSync(root)) : new Set<string>()
  const wanted = (file: string) => {
    const skill = file.split("/")[0]

    return !updating || fresh.has(skill) || kept.has(skill)
  }

  for (const [file, content] of Object.entries(files)) if (wanted(file)) write(file, content)
  for (const [file, source] of Object.entries(images)) if (wanted(file)) write(file, () => imageBytes(source))
  fs.writeFileSync(marker, "")

  function write(file: string, content: string | (() => Buffer)) {
    const target = path.join(root, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (typeof content === "string" && fs.existsSync(target) && shipped.has(sha256(fs.readFileSync(target))))
      fs.rmSync(target)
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
