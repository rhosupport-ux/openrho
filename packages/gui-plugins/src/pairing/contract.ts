import { Schema } from "effect"
import { Ipc } from "@openrho/plugin/gui"

/** What main learned about Tailscale on this machine, as the pairing dialog reads it. */
export const TailscaleStep = Schema.Union([
  Schema.Struct({ status: Schema.Literal("not-installed") }),
  Schema.Struct({ status: Schema.Literal("login-needed") }),
  Schema.Struct({ status: Schema.Literal("login"), url: Schema.String }),
  Schema.Struct({ status: Schema.Literal("ready") }),
  Schema.Struct({ status: Schema.Literal("served"), address: Schema.String }),
  Schema.Struct({ status: Schema.Literal("https-off"), url: Schema.String }),
])

/**
 * Keeps this machine's display awake, gives the background service a new password, and sets Tailscale up. The window
 * asks the local server for pairing codes through its own `ServerRef`; these need the main process.
 */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Gives the background service a new password and starts it again: whoever knew the old one is out. */
    resetPassword: {},
    /** Whether main holds the display sleep blocker. */
    screenActive: { output: Schema.Boolean },
    /** Holds or releases the display sleep blocker, and remembers the choice. */
    setScreenActive: { input: Schema.Boolean },
    /** Whether this machine has Tailscale and whether it is signed in. */
    tailscale: { output: TailscaleStep },
    /** Starts signing in to Tailscale, and answers with the sign-in URL while the person is on it. */
    tailscaleLogin: { output: TailscaleStep },
    /** Sets Tailscale Serve up for the local server's port, and answers with the address it found. */
    tailscaleServe: { input: Schema.Number, output: TailscaleStep },
  },
})
