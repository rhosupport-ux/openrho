import { Plugin } from "@openrho/plugin/tui"
import { createMermaidCodeBlockRenderer } from "./markdown.js"
import { resolveOpenRhoDiagramPalette } from "./palette.js"

export default Plugin.define({
  id: "openrho.merman",
  setup(context) {
    context.markdown.registerCodeBlockRenderer(
      "mermaid",
      createMermaidCodeBlockRenderer(context.renderer, () => ({
        colors: resolveOpenRhoDiagramPalette(context.theme, context.themeMode),
      })),
    )
  },
})
