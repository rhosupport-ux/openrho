import { Schema } from "effect"
import { Ipc } from "@openrho/plugin/gui"

const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum))

const Id = text(64)

/** A saved sign-in as Settings lists it: never its password. */
export const PasswordItem = Schema.Struct({
  id: Id,
  /** The one origin it is ever filled on, as `new URL(...).origin` writes it. */
  site: text(2_048),
  username: Schema.String.check(Schema.isMaxLength(1_024)),
  /** The person said the agent may sign in here without asking again. */
  agent: Schema.Boolean,
})

export type PasswordItem = typeof PasswordItem.Type

/**
 * Whether passwords can be kept here.
 * - `loading`: not looked at yet; `prepare` does.
 * - `ready`: the computer's own safe holds the key.
 * - `missing`: this computer has no safe that works, as on Linux without a keyring. Nothing is saved.
 * - `locked`: there are saved passwords the safe no longer opens. They stay on disk until the person deletes them.
 */
export const PasswordSafe = Schema.Literals(["loading", "ready", "missing", "locked"])

export type PasswordSafe = typeof PasswordSafe.Type

export const PasswordState = Schema.Struct({
  safe: PasswordSafe,
  /** Offer to save a sign-in the person typed. */
  offer: Schema.Boolean,
  /** What the agent may do: ask each time, or never sign in. A single site's yes is on its item. */
  agent: Schema.Literals(["ask", "never"]),
  passkeys: Schema.Boolean,
  /** This computer shows a window for passkeys: Windows only, today. */
  passkeysHere: Schema.Boolean,
  /** Sites the person never wants to be asked about. */
  quiet: Schema.Int,
  items: Schema.Array(PasswordItem),
})

export type PasswordState = typeof PasswordState.Type

export const PasswordImport = Schema.Union([
  Schema.Struct({ type: Schema.Literal("imported"), added: Schema.Int, known: Schema.Int, skipped: Schema.Int }),
  Schema.Struct({ type: Schema.Literal("failed"), reason: Schema.Literals(["read", "format", "safe"]) }),
])

export type PasswordImport = typeof PasswordImport.Type

/** Saved passwords, for Settings › Browser. No method gives a password to a window: `copy` puts it on the clipboard. */
export const BrowserPasswords = Ipc.define({
  id: "browser.passwords",
  state: PasswordState,
  methods: {
    prepare: {},
    settings: {
      input: Schema.Struct({
        offer: Schema.optionalKey(Schema.Boolean),
        agent: Schema.optionalKey(Schema.Literals(["ask", "never"])),
        passkeys: Schema.optionalKey(Schema.Boolean),
      }),
    },
    /** Adds a sign-in typed by hand, or changes the one of that name on that site. */
    save: {
      input: Schema.Struct({ site: text(2_048), username: Schema.String.check(Schema.isMaxLength(1_024)), password: text(1_024) }),
      output: Schema.Literals(["saved", "site", "short", "safe"]),
    },
    allow: { input: Schema.Struct({ id: Id, agent: Schema.Boolean }) },
    /** Asks for the person first (Windows Hello, Touch ID, or a plain question), then copies; forgotten after a minute. */
    copy: { input: Schema.Struct({ id: Id }), output: Schema.Literals(["copied", "refused"]) },
    remove: { input: Schema.Struct({ id: Id }) },
    clear: {},
    /** Forgets the sites the person never wanted to be asked about. */
    ask: {},
    importFile: { input: Schema.Struct({ path: text(4_096) }), output: PasswordImport },
    /** Deletes the file `importFile` read last, in which every password can be read. */
    discardFile: {},
  },
})
