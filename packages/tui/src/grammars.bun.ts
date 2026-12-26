/// <reference path="./grammars.d.ts" />
import clojureHighlights from "../grammars/clojure.scm" with { type: "file" }
import clojureWasm from "../grammars/tree-sitter-clojure.wasm" with { type: "file" }
import vueWasm from "../grammars/tree-sitter-vue.wasm" with { type: "file" }
import vueTags from "../grammars/vue-html-tags.scm" with { type: "file" }
import vueHighlights from "../grammars/vue.scm" with { type: "file" }

// Carried by the app: the published files of these two live under an account nothing of ours calls.
export const vue = { wasm: vueWasm, highlights: [vueTags, vueHighlights] }
export const clojure = { wasm: clojureWasm, highlights: [clojureHighlights] }
