import { Schema } from "effect"
import { Ipc } from "@openrho/plugin/gui"

/** What is beside the chat: no page made here, one, or one whose PDF was saved. */
export type Shown = "none" | "page" | "saved"

/** Main holds the pages beside the chat, so it says when there is one and saves it. */
export const Pages = Ipc.define({
  id: "design",
  /** What this window shows. */
  state: Schema.Literals(["none", "page", "saved"]),
  methods: {
    /** Asks where to save the page on screen, then saves it as a PDF. */
    save: { output: Schema.Literals(["saved", "cancelled", "none"]) },
    /** Opens the PDF saved from the page on screen. */
    open: {},
  },
})
