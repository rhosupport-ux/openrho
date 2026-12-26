import { Plugin } from "@openrho/plugin/tui"

// A dialog that throws while rendering (rhobear75/rho#61101).
export default Plugin.define({
  id: "fixture.dialog-throw",
  setup(context) {
    context.ui.dialog.show(() => {
      throw new Error("dialog exploded")
    })
  },
})
