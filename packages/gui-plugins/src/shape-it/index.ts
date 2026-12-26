import { Schema } from "effect"
import { Plugin, Store } from "@openrho/plugin/gui"
import en from "./i18n/en"

/** 3D files stand in the file view finished and lit, and "Shape it" opens ShapeRho's editor on them beside the chat. */
export default Plugin.define({
  stores: {
    // The slicer that was used last, and the printer in each.
    print: Store.global(
      Schema.Struct({
        slicer: Schema.optionalKey(Schema.String),
        printers: Schema.Record(Schema.String, Schema.String),
      }),
      { printers: {} },
    ),
  },
  i18n: { en },
})
