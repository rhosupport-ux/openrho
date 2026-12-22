import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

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
 * Turns on remote access and keeps this machine's display awake while another device uses it. The window asks the
 * local server for its remote address and pairing codes through its own `ServerRef`; remote access, which changes
 * the background service's settings through the CLI, and the display sleep blocker need the main process.
 */
export const Pairing = Ipc.define({
  id: "pairing",
  methods: {
    /** Whether remote access is on: the background service serves an OpenTunnel address. */
    remote: { output: Schema.Boolean },
    /**
     * Turns remote access on or off, then starts the background service again. Turning it on the first time creates
     * the tunnel, which can take a minute.
     */
    setRemote: { input: Schema.Boolean },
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
