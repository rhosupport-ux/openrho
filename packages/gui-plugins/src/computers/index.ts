import { builtinCatalog } from "@openrho/plugin/gui/builtin"
import { Plugin, Store } from "@openrho/plugin/gui"
import { Schema } from "effect"
import en from "./i18n/en"
import { Computer } from "./state"

export default Plugin.define({
  i18n: builtinCatalog({ en }),
  stores: {
    /** The last list this window saw, so its computers stay listed, as stopped, until the first answer. */
    known: Store.global(Schema.Struct({ computers: Schema.Array(Computer) }), { computers: [] }),
  },
})
