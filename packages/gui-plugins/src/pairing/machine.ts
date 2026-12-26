/** How many times a failed read of the display sleep setting is tried again, as a query's default retries did. */
export const SCREEN_READ_RETRIES = 3

/** The wait before read retry `failures`: 1, 2, then 4 seconds, a query's default backoff. */
export function screenReadDelay(failures: number) {
  return Math.min(1_000 * 2 ** failures, 30_000)
}

/** How long one request for a pairing code may take. */
export const CODE_TIMEOUT_MS = 15_000

/** How long one read or change of the display sleep setting may take. */
export const SCREEN_TIMEOUT_MS = 15_000

/** How long one read of Tailscale's state may take. */
export const TAILSCALE_CHECK_TIMEOUT_MS = 15_000

/**
 * How long starting the sign-in may take: `tailscale up --json` answers when the person finishes signing in, or as
 * soon as the state carries the sign-in URL.
 */
export const TAILSCALE_LOGIN_TIMEOUT_MS = 60_000

/** How long setting up Tailscale Serve for the local server may take. */
export const TAILSCALE_SERVE_TIMEOUT_MS = 30_000

/** How many answers the flow waits through while the person signs in, one a second: about three minutes. */
export const TAILSCALE_RETRIES = 180

/** The wait between the flow's answers while the person signs in. */
export const TAILSCALE_RETRY_DELAY_MS = 1_000

/** Where the person gets Tailscale when the machine does not have it. */
export const TAILSCALE_DOWNLOAD_URL = "https://tailscale.com/download"

/**
 * What main learned about Tailscale on this machine. `login` carries the URL the person signs in at, which
 * `tailscale up` prints; `https-off` carries Tailscale's own link that turns HTTPS certificates on.
 */
export type TailscaleStep =
  | { readonly status: "not-installed" }
  | { readonly status: "login-needed" }
  | { readonly status: "login"; readonly url: string }
  | { readonly status: "ready" }
  | { readonly status: "served"; readonly address: string }
  | { readonly status: "https-off"; readonly url: string }

/** Pairing's main side as the page reads it: Tailscale and the display sleep setting go through it. */
export type MainStatus =
  | { readonly status: "active"; readonly generation: number }
  /** The main side is starting or restarting. */
  | { readonly status: "pending" }
  /** The main side is disabled or failed, or this is the web. */
  | { readonly status: "inactive" }

/** Whether main keeps the display awake, read and changed through one generation of pairing's main side. */
export type ScreenState =
  | { readonly status: "pending" }
  | { readonly status: "inactive" }
  | {
      readonly status: "loading"
      readonly generation: number
      readonly attempt: number
      /** A read runs, or the wait before the next read after a failure. */
      readonly step: "reading" | "waiting"
      readonly failures: number
    }
  | { readonly status: "ready"; readonly generation: number; readonly enabled: boolean }
  | {
      readonly status: "changing"
      readonly generation: number
      readonly attempt: number
      readonly enabled: boolean
      /** The setting before the change, when it was known. */
      readonly previous: boolean | undefined
    }
  | { readonly status: "failed"; readonly generation: number; readonly previous: boolean | undefined }
  | { readonly status: "disposed" }

/** The "Pair a device" dialog. Exactly one variant owns its body. */
export type DialogState =
  | { readonly status: "closed" }
  /** There is no local server to make a code. */
  | { readonly status: "unavailable" }
  /** No address of the person's own is known yet: they type one, or set one up through Tailscale. */
  | { readonly status: "choose" }
  /** `address` is the origin the link and QR code carry: the one the person chose, or Tailscale Serve's. */
  | { readonly status: "code"; readonly attempt: number; readonly address: string }
  | {
      readonly status: "ready"
      readonly address: string
      readonly code: string
      readonly url: string
      readonly expiresIn: number
      readonly loadedAt: number
      /** The attempt fetching the next code while this one stays on screen. */
      readonly refreshing: number | undefined
    }
  | { readonly status: "code-error"; readonly address: string }
  /** The dialog is setting pairing up through Tailscale. */
  | {
      readonly status: "tailscale"
      readonly attempt: number
      /**
       * checking: main is reading Tailscale's state; install: the machine does not have Tailscale; login: the
       * sign-in URL is open and the flow waits for it; serving: Serve is being set up; https-off: Serve needs
       * HTTPS certificates turned on first, at `url`.
       */
      readonly step: "checking" | "install" | "login" | "serving" | "https-off"
      readonly url: string | undefined
      readonly retries: number
    }
  /** Tailscale could not set pairing up. */
  | { readonly status: "failed" }

/**
 * The pairing page: the code that pairs through an address of the person's own, and the display sleep setting. (The
 * way through the RHOBEAR account needs no code; the app's Pair a Phone place shows it.) `issued` is the last attempt
 * handed out.
 */
export type PairingState = {
  readonly issued: number
  /** Whether the local server is listed. Codes come from it, so they never wait for main. */
  readonly server: boolean
  /** The HTTPS address the user chose for pairing, such as Tailscale Serve's, as `rho pair --url` takes it. */
  readonly address: string | undefined
  readonly main: MainStatus | { readonly status: "disposed" }
  readonly screen: ScreenState
  readonly dialog: DialogState
}

export type PairingEvent =
  | { readonly type: "main.changed"; readonly main: MainStatus }
  | { readonly type: "server.changed"; readonly available: boolean }
  | { readonly type: "screen.read.succeeded"; readonly attempt: number; readonly enabled: boolean }
  /** The display sleep setting's read failed or timed out. */
  | { readonly type: "screen.read.failed"; readonly attempt: number }
  /** The user flipped the "Keep screen active" switch. */
  | { readonly type: "screen.toggled"; readonly enabled: boolean }
  /** The user clicked "Try again" beside the display sleep setting's error. */
  | { readonly type: "screen.retry" }
  | { readonly type: "screen.change.succeeded"; readonly attempt: number }
  /** The display sleep setting's change failed or timed out. */
  | { readonly type: "screen.change.failed"; readonly attempt: number }
  /** The user clicked "Pair device". */
  | { readonly type: "dialog.opened" }
  | { readonly type: "dialog.closed" }
  /** A `wait` effect's delay ended; `for` names the phase it belongs to, as the effect did. */
  | { readonly type: "wait.ended"; readonly for: "screen" | "tailscale"; readonly attempt: number }
  | {
      readonly type: "code.loaded"
      readonly attempt: number
      readonly code: string
      readonly expiresIn: number
      readonly now: number
    }
  /** The code request failed or timed out. */
  | { readonly type: "code.failed"; readonly attempt: number }
  | { readonly type: "code.refresh" }
  /** The user saved the dialog's address field; undefined, from an empty field, forgets it. */
  | { readonly type: "address.saved"; readonly address: string | undefined }
  /** The user pressed "Use Tailscale". */
  | { readonly type: "tailscale.requested" }
  /** Main answered about Tailscale on this machine. */
  | { readonly type: "tailscale.result"; readonly attempt: number; readonly result: TailscaleStep }
  /** The Tailscale call failed or timed out. */
  | { readonly type: "tailscale.failed"; readonly attempt: number }
  | { readonly type: "retry" }
  /** The dialog's clock: a code that expired, even while the window slept, is replaced. */
  | { readonly type: "tick"; readonly now: number }
  | { readonly type: "disposed" }

export type PairingEffect =
  | { readonly type: "read-screen"; readonly generation: number; readonly attempt: number; readonly timeoutMs: number }
  | {
      readonly type: "set-screen"
      readonly generation: number
      readonly attempt: number
      readonly enabled: boolean
      readonly timeoutMs: number
    }
  /** Waits before the next read of the setting or the next look at Tailscale; ends with `wait.ended` for the same phase. */
  | {
      readonly type: "wait"
      readonly for: "screen" | "tailscale"
      readonly attempt: number
      readonly delayMs: number
    }
  | { readonly type: "fetch-code"; readonly attempt: number; readonly timeoutMs: number }
  /** Ends an attempt's request and timer. */
  | { readonly type: "abort"; readonly attempt: number }
  | { readonly type: "open-dialog" }
  | { readonly type: "close-dialog" }
  /** Remembers the chosen address, so the next pairing uses it too. */
  | { readonly type: "store-address"; readonly address: string | undefined }
  /** Reads Tailscale's state: not installed, signed out, or ready to set Serve up. */
  | { readonly type: "tailscale-check"; readonly attempt: number; readonly timeoutMs: number }
  /** Starts signing in to Tailscale, whose sign-in URL the answer carries. */
  | { readonly type: "tailscale-login"; readonly attempt: number; readonly timeoutMs: number }
  /** Sets Tailscale Serve up for the local server. */
  | { readonly type: "tailscale-serve"; readonly attempt: number; readonly timeoutMs: number }
  /** Opens a Tailscale page in the system browser: their download, sign-in, or HTTPS setup. */
  | { readonly type: "open-external"; readonly url: string }

export type PairingTransition = { readonly state: PairingState; readonly effects: readonly PairingEffect[] }

const NONE: readonly PairingEffect[] = []

export function createPairingState(address?: string): PairingState {
  return {
    issued: 0,
    server: false,
    address,
    main: { status: "pending" },
    screen: { status: "pending" },
    dialog: { status: "closed" },
  }
}

export function transitionPairing(state: PairingState, event: PairingEvent): PairingTransition {
  const screen = state.screen
  const dialog = state.dialog

  if (state.main.status === "disposed") return { state, effects: NONE }

  if (event.type === "disposed") {
    const close: readonly PairingEffect[] = dialog.status === "closed" ? [] : [{ type: "close-dialog" }]

    return {
      state: { ...state, main: { status: "disposed" }, screen: { status: "disposed" }, dialog: { status: "closed" } },
      effects: [...abortScreen(screen), ...abortDialog(dialog), ...close],
    }
  }

  if (event.type === "main.changed") {
    const main = event.main

    if (main.status !== "active") {
      if (state.main.status === main.status && screen.status === main.status) return { state, effects: NONE }

      return { state: { ...state, main, screen: { status: main.status } }, effects: abortScreen(screen) }
    }

    if (
      state.main.status === "active" &&
      state.main.generation === main.generation &&
      "generation" in screen &&
      screen.generation === main.generation
    )
      return { state, effects: NONE }

    const attempt = state.issued + 1

    // The setting is read again through the new generation, so it keeps no answer or error from the last one.
    return {
      state: {
        ...state,
        issued: attempt,
        main,
        screen: { status: "loading", generation: main.generation, attempt, step: "reading", failures: 0 },
      },
      effects: [
        ...abortScreen(screen),
        { type: "read-screen", generation: main.generation, attempt, timeoutMs: SCREEN_TIMEOUT_MS },
      ],
    }
  }

  if (
    event.type === "screen.read.succeeded" ||
    event.type === "screen.read.failed" ||
    event.type === "screen.toggled" ||
    event.type === "screen.retry" ||
    event.type === "screen.change.succeeded" ||
    event.type === "screen.change.failed" ||
    (event.type === "wait.ended" && event.for === "screen")
  )
    return transitionScreen(state, event)

  if (event.type === "server.changed") {
    if (state.server === event.available) return { state, effects: NONE }

    return settle({ ...state, server: event.available }, NONE)
  }

  if (event.type === "dialog.opened") {
    if (dialog.status !== "closed") return { state, effects: NONE }

    return settle({ ...state, dialog: { status: "choose" } }, [{ type: "open-dialog" }])
  }

  if (event.type === "dialog.closed") return toDialog(state, NONE, { status: "closed" })

  if (event.type === "address.saved") {
    if (dialog.status === "closed") return { state, effects: NONE }

    const pairing = dialog.status === "code" || dialog.status === "ready" || dialog.status === "code-error"

    if (pairing && event.address === state.address) return { state, effects: NONE }

    // The dialog starts again from the top, through the new address or without one.
    return settle({ ...state, address: event.address, dialog: { status: "choose" } }, [
      ...abortDialog(dialog),
      { type: "store-address", address: event.address },
    ])
  }

  if (event.type === "tailscale.requested") {
    if (dialog.status === "closed") return { state, effects: NONE }

    const attempt = state.issued + 1

    return {
      state: {
        ...state,
        issued: attempt,
        dialog: { status: "tailscale", attempt, step: "checking", url: undefined, retries: 0 },
      },
      effects: [...abortDialog(dialog), { type: "tailscale-check", attempt, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }],
    }
  }

  if (event.type === "retry") {
    if (dialog.status !== "failed") return { state, effects: NONE }

    // The Tailscale flow checks again from the top.
    const attempt = state.issued + 1

    return {
      state: {
        ...state,
        issued: attempt,
        dialog: { status: "tailscale", attempt, step: "checking", url: undefined, retries: 0 },
      },
      effects: [{ type: "tailscale-check", attempt, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }],
    }
  }

  return transitionCode(state, event)
}

/**
 * The display sleep setting. A read that fails is tried again. After the last failure, "Try again" reads it
 * afresh, and the switch stays enabled, so flipping it sets the value outright. Nothing else depends on it.
 */
function transitionScreen(
  state: PairingState,
  event: Extract<
    PairingEvent,
    {
      type:
        | "screen.read.succeeded"
        | "screen.read.failed"
        | "screen.toggled"
        | "screen.retry"
        | "screen.change.succeeded"
        | "screen.change.failed"
        | "wait.ended"
    }
  >,
): PairingTransition {
  const screen = state.screen
  const attempt = state.issued + 1

  if (event.type === "screen.retry") {
    if (screen.status !== "failed") return { state, effects: NONE }

    return {
      state: {
        ...state,
        issued: attempt,
        screen: { status: "loading", generation: screen.generation, attempt, step: "reading", failures: 0 },
      },
      effects: [{ type: "read-screen", generation: screen.generation, attempt, timeoutMs: SCREEN_TIMEOUT_MS }],
    }
  }

  if (event.type === "screen.read.succeeded" || event.type === "screen.read.failed") {
    if (screen.status !== "loading" || screen.step !== "reading" || screen.attempt !== event.attempt)
      return { state, effects: NONE }

    const effects: readonly PairingEffect[] = [{ type: "abort", attempt: event.attempt }]

    if (event.type === "screen.read.succeeded")
      return {
        state: { ...state, screen: { status: "ready", generation: screen.generation, enabled: event.enabled } },
        effects,
      }

    if (screen.failures >= SCREEN_READ_RETRIES)
      return {
        state: { ...state, screen: { status: "failed", generation: screen.generation, previous: undefined } },
        effects,
      }

    return {
      state: {
        ...state,
        issued: attempt,
        screen: { ...screen, attempt, step: "waiting", failures: screen.failures + 1 },
      },
      effects: [...effects, { type: "wait", for: "screen", attempt, delayMs: screenReadDelay(screen.failures) }],
    }
  }

  if (event.type === "wait.ended") {
    if (screen.status !== "loading" || screen.step !== "waiting" || screen.attempt !== event.attempt)
      return { state, effects: NONE }

    return {
      state: { ...state, issued: attempt, screen: { ...screen, attempt, step: "reading" } },
      effects: [
        { type: "abort", attempt: event.attempt },
        { type: "read-screen", generation: screen.generation, attempt, timeoutMs: SCREEN_TIMEOUT_MS },
      ],
    }
  }

  if (event.type === "screen.toggled") {
    if (screen.status !== "ready" && screen.status !== "failed") return { state, effects: NONE }

    if (screen.status === "ready" && screen.enabled === event.enabled) return { state, effects: NONE }

    return {
      state: {
        ...state,
        issued: attempt,
        screen: {
          status: "changing",
          generation: screen.generation,
          attempt,
          enabled: event.enabled,
          previous: screen.status === "ready" ? screen.enabled : screen.previous,
        },
      },
      effects: [
        {
          type: "set-screen",
          generation: screen.generation,
          attempt,
          enabled: event.enabled,
          timeoutMs: SCREEN_TIMEOUT_MS,
        },
      ],
    }
  }

  if (screen.status !== "changing" || screen.attempt !== event.attempt) return { state, effects: NONE }

  return {
    state: {
      ...state,
      screen:
        event.type === "screen.change.succeeded"
          ? { status: "ready", generation: screen.generation, enabled: screen.enabled }
          : { status: "failed", generation: screen.generation, previous: screen.previous },
    },
    effects: [{ type: "abort", attempt: event.attempt }],
  }
}

/** The dialog's own requests: Tailscale, then the code and its replacements. */
function transitionCode(state: PairingState, event: PairingEvent): PairingTransition {
  const dialog = state.dialog
  const attempt = state.issued + 1

  if (event.type === "tailscale.result") {
    if (dialog.status !== "tailscale" || dialog.attempt !== event.attempt) return { state, effects: NONE }

    return transitionTailscale(state, dialog, event.result)
  }

  if (event.type === "tailscale.failed") {
    if (dialog.status !== "tailscale" || dialog.attempt !== event.attempt) return { state, effects: NONE }

    return { state: { ...state, dialog: { status: "failed" } }, effects: abortDialog(dialog) }
  }

  if (event.type === "wait.ended" && event.for === "tailscale") {
    // Signing in is waited out: the flow asks about Tailscale again, until it reports the machine ready.
    if (dialog.status !== "tailscale" || dialog.step !== "login" || dialog.attempt !== event.attempt)
      return { state, effects: NONE }

    const attempt = state.issued + 1

    return {
      state: {
        ...state,
        issued: attempt,
        dialog: { ...dialog, attempt, step: "checking" },
      },
      effects: [{ type: "tailscale-check", attempt, timeoutMs: TAILSCALE_CHECK_TIMEOUT_MS }],
    }
  }

  if (event.type === "code.loaded" || event.type === "code.failed") {
    const current =
      (dialog.status === "code" && dialog.attempt === event.attempt) ||
      (dialog.status === "ready" && dialog.refreshing === event.attempt)

    if (!current) return { state, effects: NONE }

    const url =
      event.type === "code.loaded" ? URL.parse(`/auth/connect/${event.code}`, dialog.address)?.href : undefined

    return {
      state: {
        ...state,
        dialog:
          event.type === "code.loaded" && url
            ? {
                status: "ready",
                address: dialog.address,
                code: event.code,
                url,
                expiresIn: event.expiresIn,
                loadedAt: event.now,
                refreshing: undefined,
              }
            : { status: "code-error", address: dialog.address },
      },
      effects: [{ type: "abort", attempt: event.attempt }],
    }
  }

  if (event.type === "code.refresh") {
    if (dialog.status === "code-error")
      return {
        state: { ...state, issued: attempt, dialog: { status: "code", attempt, address: dialog.address } },
        effects: [{ type: "fetch-code", attempt, timeoutMs: CODE_TIMEOUT_MS }],
      }

    if (dialog.status !== "ready" || dialog.refreshing !== undefined) return { state, effects: NONE }

    return refreshCode(state, dialog)
  }

  if (event.type === "tick") {
    // Codes are single-use, so replace the link as soon as the server forgets the current code.
    if (dialog.status !== "ready" || dialog.refreshing !== undefined || remainingSeconds(dialog, event.now) > 0)
      return { state, effects: NONE }

    return refreshCode(state, dialog)
  }

  return { state, effects: NONE }
}

/** What the dialog does with one answer about Tailscale on this machine. */
function transitionTailscale(
  state: PairingState,
  dialog: Extract<DialogState, { status: "tailscale" }>,
  result: TailscaleStep,
): PairingTransition {
  const attempt = state.issued + 1
  // The answer ends the request that ran, so its timer never fails the phase that follows.
  const abort = abortDialog(dialog)

  if (result.status === "not-installed")
    return {
      state: { ...state, dialog: { ...dialog, step: "install", url: undefined } },
      effects: [...abort, { type: "open-external", url: TAILSCALE_DOWNLOAD_URL }],
    }

  // Signing in starts with its own command, which answers with the URL to open.
  if (result.status === "login-needed")
    return {
      state: { ...state, issued: attempt, dialog: { ...dialog, attempt, step: "login", url: undefined } },
      effects: [...abort, { type: "tailscale-login", attempt, timeoutMs: TAILSCALE_LOGIN_TIMEOUT_MS }],
    }

  if (result.status === "login") {
    // The same sign-in URL on the next poll never opens the browser again; a renewed one does.
    const same = dialog.url === result.url
    const retries = same ? dialog.retries + 1 : dialog.retries

    if (retries >= TAILSCALE_RETRIES) return { state: { ...state, dialog: { status: "failed" } }, effects: abort }

    const open: readonly PairingEffect[] = same ? [] : [{ type: "open-external", url: result.url }]

    return {
      state: { ...state, dialog: { ...dialog, step: "login", url: result.url, retries } },
      effects: [
        ...abort,
        ...open,
        { type: "wait", for: "tailscale", attempt: dialog.attempt, delayMs: TAILSCALE_RETRY_DELAY_MS },
      ],
    }
  }

  if (result.status === "ready")
    return {
      state: { ...state, issued: attempt, dialog: { ...dialog, attempt, step: "serving", url: undefined } },
      effects: [...abort, { type: "tailscale-serve", attempt, timeoutMs: TAILSCALE_SERVE_TIMEOUT_MS }],
    }

  // Serve is up: pairing goes through the address it found, as if the person had typed it.
  if (result.status === "served") {
    const next = state.issued + 1

    return {
      state: {
        ...state,
        address: result.address,
        issued: next,
        dialog: { status: "code", attempt: next, address: result.address },
      },
      effects: [
        ...abort,
        { type: "store-address", address: result.address },
        { type: "fetch-code", attempt: next, timeoutMs: CODE_TIMEOUT_MS },
      ],
    }
  }

  // Serve needs HTTPS certificates turned on first, at Tailscale's own link.
  return { state: { ...state, dialog: { ...dialog, step: "https-off", url: result.url } }, effects: abort }
}

function refreshCode(state: PairingState, dialog: Extract<DialogState, { status: "ready" }>): PairingTransition {
  const attempt = state.issued + 1

  return {
    state: { ...state, issued: attempt, dialog: { ...dialog, refreshing: attempt } },
    effects: [{ type: "fetch-code", attempt, timeoutMs: CODE_TIMEOUT_MS }],
  }
}

/** Moves an open dialog to the phase that follows from the server and the address, after either changed. */
function settle(state: PairingState, effects: readonly PairingEffect[]): PairingTransition {
  const dialog = state.dialog

  if (dialog.status === "closed") return { state, effects }

  // Codes come from the local server.
  if (!state.server) return toDialog(state, effects, { status: "unavailable" })

  if (dialog.status !== "choose" && dialog.status !== "unavailable") return { state, effects }

  if (state.address === undefined) return toDialog(state, effects, { status: "choose" })

  const attempt = state.issued + 1

  return {
    state: { ...state, issued: attempt, dialog: { status: "code", attempt, address: state.address } },
    effects: [...effects, { type: "fetch-code", attempt, timeoutMs: CODE_TIMEOUT_MS }],
  }
}

function toDialog(
  state: PairingState,
  effects: readonly PairingEffect[],
  next: Extract<DialogState, { status: "closed" | "unavailable" | "choose" }>,
): PairingTransition {
  const dialog = state.dialog

  if (dialog.status === next.status) return { state, effects }

  return { state: { ...state, dialog: next }, effects: [...effects, ...abortDialog(dialog)] }
}

function abortScreen(screen: ScreenState): readonly PairingEffect[] {
  return screen.status === "loading" || screen.status === "changing" ? [{ type: "abort", attempt: screen.attempt }] : []
}

function abortDialog(dialog: DialogState): readonly PairingEffect[] {
  if (dialog.status === "code" || dialog.status === "tailscale") return [{ type: "abort", attempt: dialog.attempt }]

  if (dialog.status === "ready" && dialog.refreshing !== undefined)
    return [{ type: "abort", attempt: dialog.refreshing }]

  return []
}

/** The event that reports an effect that threw before it could answer, so its phase still ends. */
export function pairingEffectFailed(effect: PairingEffect): PairingEvent | undefined {
  if (effect.type === "read-screen") return { type: "screen.read.failed", attempt: effect.attempt }

  if (effect.type === "set-screen") return { type: "screen.change.failed", attempt: effect.attempt }

  if (effect.type === "wait") return { type: "wait.ended", for: effect.for, attempt: effect.attempt }

  if (effect.type === "fetch-code") return { type: "code.failed", attempt: effect.attempt }

  if (effect.type === "tailscale-check" || effect.type === "tailscale-login" || effect.type === "tailscale-serve")
    return { type: "tailscale.failed", attempt: effect.attempt }

  if (effect.type === "open-dialog") return { type: "dialog.closed" }

  return undefined
}

/** What the pairing settings page shows. */
export function viewPairingPage(state: PairingState) {
  const screen = state.screen
  const mainActive = state.main.status === "active"

  return {
    mainActive,
    pairDisabled: !mainActive || !state.server,
    // A change shows its target; a failed one shows the setting it left.
    screenChecked:
      ((screen.status === "changing" || screen.status === "ready") && screen.enabled) ||
      (screen.status === "failed" && screen.previous === true),
    // A failed read or change keeps the switch enabled, so flipping it tries again.
    screenDisabled: screen.status !== "ready" && screen.status !== "failed",
    // The error shows with "Try again", which reads the setting again.
    screenError: screen.status === "failed",
    // Pending main is still starting; anything else that leaves it inactive keeps pairing from turning on.
    unavailable: state.main.status === "inactive" || !state.server,
  }
}

export type DialogView =
  | { readonly kind: "unavailable" }
  | { readonly kind: "choose" }
  | { readonly kind: "loading" }
  | {
      readonly kind: "ready"
      readonly url: string
      /** The QR code's content, as `rho pair` prints it: {"code","urls"} JSON the app's scanner reads. */
      readonly qr: string
      readonly refreshing: boolean
    }
  | { readonly kind: "code-error" }
  | { readonly kind: "failed" }
  /** The dialog is setting pairing up through Tailscale. */
  | { readonly kind: "tailscale-checking" }
  | { readonly kind: "tailscale-serving" }
  /** `url` says whether the sign-in URL is open; before it, the flow is still starting the sign-in. */
  | { readonly kind: "tailscale-login"; readonly url: boolean }
  | { readonly kind: "tailscale-install" }
  /** Serve needs HTTPS certificates on first, at Tailscale's own link. */
  | { readonly kind: "tailscale-https"; readonly url: string }

export function viewDialog(dialog: DialogState): DialogView {
  if (dialog.status === "choose") return { kind: "choose" }

  if (dialog.status === "code") return { kind: "loading" }

  if (dialog.status === "tailscale") {
    if (dialog.step === "install") return { kind: "tailscale-install" }

    if (dialog.step === "login") return { kind: "tailscale-login", url: dialog.url !== undefined }

    if (dialog.step === "serving") return { kind: "tailscale-serving" }

    if (dialog.step === "https-off" && dialog.url) return { kind: "tailscale-https", url: dialog.url }

    return { kind: "tailscale-checking" }
  }

  if (dialog.status === "ready")
    return {
      kind: "ready",
      url: dialog.url,
      qr: JSON.stringify({ code: dialog.code, urls: [dialog.address] }),
      refreshing: dialog.refreshing !== undefined,
    }

  if (dialog.status === "code-error") return { kind: "code-error" }

  if (dialog.status === "failed") return { kind: "failed" }

  return { kind: "unavailable" }
}

/** The link the dialog shows, which the copy button copies. */
export function dialogUrl(dialog: DialogState) {
  return dialog.status === "ready" ? dialog.url : undefined
}

/** Whole seconds until the shown code expires. */
export function remainingSeconds(dialog: DialogState, now: number) {
  if (dialog.status !== "ready") return 0

  // The clock can lag a fresh code by up to a second; a negative age would show one second too many.
  return Math.max(0, dialog.expiresIn - Math.floor(Math.max(0, now - dialog.loadedAt) / 1000))
}
