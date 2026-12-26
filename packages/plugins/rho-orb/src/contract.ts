import { Schema } from "effect"
import { Ipc } from "@openrho/plugin/gui"

/** The orb's window belongs to main; the talking belongs to the app window whose chat it talks to. */
export const Orb = Ipc.define({
  id: "rho-orb",
  methods: {
    /** How this window's talk is going, for the orb to show. */
    look: {
      input: Schema.Struct({
        phase: Schema.Literals(["idle", "listening", "thinking", "speaking"]),
        level: Schema.Finite,
        label: Schema.String,
      }),
    },
    /** Rho says this in a bubble beside the orb. True when it is on the screen. */
    tell: {
      input: Schema.Struct({
        id: Schema.String,
        title: Schema.String,
        message: Schema.String,
        detail: Schema.String,
        asks: Schema.Boolean,
      }),
      output: Schema.Boolean,
    },
    /** This window started anew, so nothing it told before can be opened from it. */
    fresh: {},
    /** It was answered or read. */
    dismiss: { input: Schema.String },
    /** Brings this window forward. */
    open: {},
  },
  events: {
    /** The orb was pressed, meaning the chat in this window. */
    talk: Schema.Null,
    /** The person opened what this window told with that id. */
    show: Schema.String,
    /** The person turned the orb off. */
    quiet: Schema.Null,
  },
})
