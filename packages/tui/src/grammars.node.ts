import path from "node:path"
import { fileURLToPath } from "node:url"

const resolve = (name: string) =>
  process.env.OPENRHO_NODE_ASSETS_DIR
    ? path.join(process.env.OPENRHO_NODE_ASSETS_DIR, `@openrho/tui/grammars/${name}`)
    : fileURLToPath(new URL(`../grammars/${name}`, import.meta.url))

export const vue = {
  wasm: resolve("tree-sitter-vue.wasm"),
  highlights: [resolve("vue-html-tags.scm"), resolve("vue.scm")],
}
export const clojure = { wasm: resolve("tree-sitter-clojure.wasm"), highlights: [resolve("clojure.scm")] }
