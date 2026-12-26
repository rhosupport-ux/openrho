import { Loader } from "@openrho/ui/loader"
import { createMemo, createSignal, onCleanup, Show, untrack, type Accessor } from "solid-js"
import { renderSVG } from "@openrho/util/qr"
import { createKeyed, usePlugin, type Live, type IpcClient } from "@openrho/plugin/gui"
import type { Pairing } from "./contract"
import type { DevicesClient } from "./devices"
import { PairedDevicesSection } from "./devices-section"
import { copyEffectFailed, createCopyState, transitionCopy, viewCopy, type CopyEffect } from "./copy-machine"
import { createDispatch } from "./dispatch"
import type definition from "./index"
import {
  createPairingState,
  TAILSCALE_DOWNLOAD_URL,
  dialogUrl,
  pairingEffectFailed,
  remainingSeconds,
  transitionPairing,
  viewDialog,
  viewPairingPage,
  type DialogState,
  type MainStatus,
  type PairingEffect,
  type PairingEvent,
  type TailscaleStep,
} from "./machine"
import { localPort, parseAddress } from "./remote"

type Client = IpcClient<typeof Pairing.spec>

/** The pending clipboard timeout, or the return from "Copied" to the copy label. */
type CopyTimer = { id?: ReturnType<typeof setTimeout> }

/**
 * The parts of the local server's `ServerRef` the page uses. The renderer passes the live ref, so `client` is read
 * on every call and follows a restarted server.
 */
export type PairingServer = {
  readonly client: {
    readonly server: {
      info(options: { signal: AbortSignal }): Promise<{ readonly urls: readonly string[] }>
      pair(options: { signal: AbortSignal }): Promise<{ readonly code: string; readonly expires_in: number }>
    } & DevicesClient
  }
}

/** Where the address the user chose for pairing is kept between pairings. */
export type PairingAddressStore = {
  readonly value: string | undefined
  set(address: string | undefined): void
}

export default function PairingPage(props: {
  server: Accessor<PairingServer | undefined>
  pairing: Accessor<Live<Client>>
  address: PairingAddressStore
  /** Only the code, for the app's Pair a Phone place, in place of the settings: through which of the person's own ways. */
  pair?: "tailscale" | "address"
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui

  // Tailscale and the display setting need pairing's main side; codes come from the server, so they never wait.
  const main = () => {
    const live = props.pairing()

    return live.status === "active" ? live : undefined
  }

  const [pairingState, setPairingState] = createSignal(createPairingState(untrack(() => props.address.value)))
  const pageView = createMemo(() => viewPairingPage(pairingState()))
  // Each attempt's request and its timeout or retry delay.
  const requests = new Map<number, { controller: AbortController; timer: ReturnType<typeof setTimeout> }>()

  const dispatch = createDispatch({
    read: () => untrack(pairingState),
    write: setPairingState,
    transition: transitionPairing,
    run: (effect: PairingEffect) => run(effect),
    failed: pairingEffectFailed,
  })

  // Starts an attempt whose timer ends it with `expire`; returns the signal for its request.
  const start = (attempt: number, ms: number, expire: () => void) => {
    const controller = new AbortController()

    requests.set(attempt, { controller, timer: setTimeout(expire, ms) })

    return AbortSignal.any([ctx.signal, controller.signal])
  }

  // Reads or changes the display sleep setting through the generation that asked for it. `screenActive` has no input,
  // so its options are its only argument. The attempt's signal ends either call at its timeout, or when the page or
  // that generation goes away.
  const runScreen = (effect: Extract<PairingEffect, { type: "read-screen" | "set-screen" }>) => {
    const attempt = effect.attempt

    const fail = () =>
      dispatch({ type: effect.type === "read-screen" ? "screen.read.failed" : "screen.change.failed", attempt })

    const live = main()

    if (live?.generation !== effect.generation) return fail()

    const signal = start(attempt, effect.timeoutMs, fail)

    if (effect.type === "read-screen")
      return void live.value
        .screenActive({ signal })
        .then((enabled) => dispatch({ type: "screen.read.succeeded", attempt, enabled }), fail)

    void live.value
      .setScreenActive(effect.enabled, { signal })
      .then(() => dispatch({ type: "screen.change.succeeded", attempt }), fail)
  }

  const run = (effect: PairingEffect) => {
    if (effect.type === "abort") {
      const request = requests.get(effect.attempt)

      requests.delete(effect.attempt)
      clearTimeout(request?.timer)
      request?.controller.abort()

      return
    }

    // The code stands in the app's Pair a Phone place, which mounts and unmounts this page itself.
    if (effect.type === "open-dialog" || effect.type === "close-dialog") return

    if (effect.type === "store-address") return props.address.set(effect.address)

    if (effect.type === "read-screen" || effect.type === "set-screen") return runScreen(effect)

    if (effect.type === "wait") {
      const attempt = effect.attempt

      const phase = effect.for

      return void start(attempt, effect.delayMs, () => dispatch({ type: "wait.ended", for: phase, attempt }))
    }

    if (effect.type === "open-external") return ctx.system.openExternal(effect.url)

    const attempt = effect.attempt
    const server = props.server()

    if (effect.type === "tailscale-check" || effect.type === "tailscale-login" || effect.type === "tailscale-serve") {
      const fail = () => dispatch({ type: "tailscale.failed", attempt })

      const live = main()

      if (!live || !server) return fail()

      const signal = start(attempt, effect.timeoutMs, fail)
      const answer = (result: TailscaleStep) => dispatch({ type: "tailscale.result", attempt, result })

      if (effect.type === "tailscale-check")
        return void Promise.try(() => live.value.tailscale({ signal })).then(answer, fail)

      if (effect.type === "tailscale-login")
        return void Promise.try(() => live.value.tailscaleLogin({ signal })).then(answer, fail)

      // Serve proxies the local server's own port, which the server advertises among its addresses. Both calls
      // share the one `start` above: a second timer would expire while Serve is still running.
      return void server.client.server.info({ signal }).then((info) => {
        const port = localPort(info.urls)

        if (port === undefined) return fail()

        return Promise.try(() => live.value.tailscaleServe(port, { signal })).then(answer, fail)
      }, fail)
    }

    const failed = () => dispatch({ type: "code.failed", attempt })

    if (!server) return failed()

    void server.client.server.pair({ signal: start(attempt, effect.timeoutMs, failed) }).then(
      (pairing) =>
        dispatch({
          type: "code.loaded",
          attempt,
          code: pairing.code,
          expiresIn: pairing.expires_in,
          now: Date.now(),
        }),
      failed,
    )
  }

  // Follows pairing's main side through its generations, and its pending and inactive states, which a `Live`
  // source to `createKeyed` would not tell apart.
  createKeyed(
    (): MainStatus => {
      const live = props.pairing()

      return live.status === "active" ? { status: "active", generation: live.generation } : { status: live.status }
    },
    (status) => dispatch({ type: "main.changed", main: status }),
    {
      equals: (previous, next) =>
        previous.status === next.status &&
        (previous.status !== "active" || next.status !== "active" || previous.generation === next.generation),
    },
  )
  createKeyed(
    () => ({ available: !!props.server() }),
    (server) => dispatch({ type: "server.changed", available: server.available }),
    { equals: (previous, next) => previous.available === next.available },
  )
  onCleanup(() => dispatch({ type: "disposed" }))

  // The machine opens a dialog only once pairing can start; its page is open for nothing else.
  createKeyed(
    () => props.pair !== undefined && !pageView().pairDisabled && pairingState().dialog.status === "closed",
    (start) => {
      if (!start) return
      dispatch({ type: "dialog.opened" })
      if (props.pair === "tailscale") dispatch({ type: "tailscale.requested" })
    },
  )

  if (props.pair)
    return <PairPanel dialog={() => pairingState().dialog} address={() => pairingState().address} onEvent={dispatch} />

  return (
    <ui.SettingsLayout title={ctx.t("title")} description={ctx.t("description")}>
      <ui.SettingsSection
        footer={
          <>
            <Show when={pageView().screenError}>
              <div class="flex flex-wrap items-center gap-2">
                <p class="text-text-danger-base" role="alert">
                  {ctx.t("screenActive.error")}
                </p>
                <ui.Button size="small" variant="ghost" onClick={() => dispatch({ type: "screen.retry" })}>
                  {ctx.t("retry")}
                </ui.Button>
              </div>
            </Show>
            <Show when={pageView().unavailable}>
              <p class="text-text-danger-base" role="alert">
                {ctx.t("pair.unavailable")}
              </p>
            </Show>
          </>
        }
      >
        <ui.SettingsRow title={ctx.t("pair.title")} description={ctx.t("pair.description")}>
          <ui.Button disabled={pageView().pairDisabled} onClick={() => ctx.layout.settings("pair")}>
            {ctx.t("pair.open")}
          </ui.Button>
        </ui.SettingsRow>
        <Show when={pageView().mainActive}>
          <ui.SettingsRow
            id="settings-keep-screen-active"
            title={ctx.t("screenActive.title")}
            description={ctx.t("screenActive.description")}
          >
            <ui.Switch
              label={ctx.t("screenActive.title")}
              hideLabel
              checked={pageView().screenChecked}
              disabled={pageView().screenDisabled}
              onChange={(enabled) => dispatch({ type: "screen.toggled", enabled })}
            />
          </ui.SettingsRow>
        </Show>
      </ui.SettingsSection>
      <PairedDevicesSection
        client={() => props.server()?.client.server}
        resetPassword={() => {
          const live = main()

          return live && (() => live.value.resetPassword())
        }}
      />
    </ui.SettingsLayout>
  )
}

/**
 * The code a phone scans, in the app's Pair a Phone place: `or-pair-code` is the card beside the pool, and
 * `or-pair-acts` stands under the place's own words.
 */
function PairPanel(props: {
  dialog: Accessor<DialogState>
  /** The address the user chose, which the editor starts from. */
  address: Accessor<string | undefined>
  onEvent: (
    event: Extract<
      PairingEvent,
      {
        type: "code.refresh" | "retry" | "tick" | "dialog.closed" | "address.saved" | "tailscale.requested"
      }
    >,
  ) => void
}) {
  const ctx = usePlugin<typeof definition>()
  const system = ctx.system
  const view = createMemo(() => viewDialog(props.dialog()))
  const url = createMemo(() => dialogUrl(props.dialog()))

  // The countdown is the only clock on the page. A window that slept or was hidden ticks again as it comes back, so it
  // replaces a code that expired meanwhile at once.
  const [now, setNow] = createSignal(Date.now())

  const tick = () => {
    const time = Date.now()

    setNow(time)
    props.onEvent({ type: "tick", now: time })
  }

  const clock = setInterval(tick, 1000)
  document.addEventListener("visibilitychange", tick)
  onCleanup(() => {
    clearInterval(clock)
    document.removeEventListener("visibilitychange", tick)
    props.onEvent({ type: "dialog.closed" })
  })

  const [copyState, setCopyState] = createSignal(createCopyState())
  const copyView = createMemo(() => viewCopy(copyState(), url()))
  const copyTimer: CopyTimer = {}

  const dispatchCopy = createDispatch({
    read: () => untrack(copyState),
    write: setCopyState,
    transition: transitionCopy,
    run: (effect: CopyEffect) => runCopy(effect),
    failed: copyEffectFailed,
  })

  const runCopy = (effect: CopyEffect) => {
    if (effect.type === "cancel-timer") return clearTimeout(copyTimer.id)

    const attempt = effect.attempt

    if (effect.type === "schedule-feedback") {
      copyTimer.id = setTimeout(() => dispatchCopy({ type: "feedback.ended", attempt }), effect.delayMs)

      return
    }

    copyTimer.id = setTimeout(() => dispatchCopy({ type: "copy.failed", attempt }), effect.timeoutMs)
    void Promise.try(() => system.copy(effect.url)).then(
      () => dispatchCopy({ type: "copy.succeeded", attempt }),
      () => dispatchCopy({ type: "copy.failed", attempt }),
    )
  }

  onCleanup(() => dispatchCopy({ type: "disposed" }))

  // The address editor: its text, and whether the last save was refused. It only reads and hands over an address;
  // the page's machine owns what pairs through it.
  const [editing, setEditing] = createSignal(false)
  const [draft, setDraft] = createSignal("")
  const [invalid, setInvalid] = createSignal(false)

  // Another phase, such as Tailscale, leaves the editor. Without an address there is nothing but the editor.
  createKeyed(
    () => view().kind,
    (kind) => setEditing(kind === "choose"),
  )

  const edit = () => {
    setDraft(props.address() ?? "")
    setInvalid(false)
    setEditing(true)
  }

  const save = () => {
    const parsed = parseAddress(draft())

    // An empty one takes the address away; where there is none yet, it would only close the editor.
    if (!parsed || (view().kind === "choose" && !parsed.address)) return setInvalid(true)

    setEditing(false)
    dispatchCopy({ type: "reset" })
    props.onEvent({ type: "address.saved", address: parsed.address })
  }

  const refresh = () => {
    dispatchCopy({ type: "reset" })
    props.onEvent({ type: "code.refresh" })
  }

  const tailscale = () => props.onEvent({ type: "tailscale.requested" })

  const ready = createMemo(() => {
    const current = view()

    return current.kind === "ready" ? current : undefined
  })

  // The QR code carries the address as `rho pair` prints it, {"code","urls"} JSON, which the
  // app's scanner reads. Keyed by its content, so the countdown and a refresh in flight never draw it again.
  const payload = createMemo(() => ready()?.qr)

  const qr = createMemo(() => {
    const value = payload()

    // Scanners expect dark modules on a light quiet zone, so the code keeps black on white in every theme.
    return value ? renderSVG(value, { border: 0 }) : undefined
  })

  /** What stands in the code's place while there is none: a wait, a step for the person, or a failure. */
  const instead = createMemo(
    (): {
      title: string
      text?: string
      waits?: boolean
      bad?: boolean
      open?: { url: string; label: string }
      again?: () => void
    } => {
      const current = view()

      switch (current.kind) {
        case "choose":
          return { title: ctx.t("choose.title"), text: ctx.t("choose.text") }
        case "loading":
          return { title: ctx.t("code.loading"), waits: true }
        case "tailscale-checking":
          return { title: ctx.t("tailscale.checking"), waits: true }
        case "tailscale-serving":
          return { title: ctx.t("tailscale.serving"), waits: true }
        case "tailscale-login":
          return {
            title: ctx.t(current.url ? "tailscale.login.title" : "tailscale.login.opening"),
            text: ctx.t("tailscale.login.description"),
            waits: true,
          }
        case "tailscale-install":
          return {
            title: ctx.t("tailscale.install.title"),
            text: ctx.t("tailscale.install.description"),
            open: { url: TAILSCALE_DOWNLOAD_URL, label: ctx.t("tailscale.install.get") },
            again: tailscale,
          }
        case "tailscale-https":
          return {
            title: ctx.t("tailscale.https.title"),
            text: ctx.t("tailscale.https.description"),
            open: { url: current.url, label: ctx.t("tailscale.https.open") },
            again: tailscale,
          }
        case "failed":
          return {
            title: ctx.t("tailscale.error"),
            text: ctx.t("tailscale.other"),
            bad: true,
            again: () => props.onEvent({ type: "retry" }),
          }
        case "code-error":
          return { title: ctx.t("error"), bad: true, again: refresh }
        default:
          return { title: ctx.t("pair.unavailable"), bad: true }
      }
    },
  )

  return (
    <>
      {/* White at night too, for the camera: so day's inks are what is written on it. */}
      <div class="or-pair-code" data-theme="light">
        <Show
          when={ready()}
          fallback={
            <div class="or-pair-instead" role={instead().bad ? "alert" : "status"}>
              <Show when={instead().waits}>
                <Loader class="size-5" />
              </Show>
              <b>{instead().title}</b>
              <Show when={instead().text}>
                <p>{instead().text}</p>
              </Show>
              <Show when={instead().open}>
                {(open) => (
                  <button type="button" class="rb-btn rb-small" onClick={() => system.openExternal(open().url)}>
                    {open().label}
                  </button>
                )}
              </Show>
              <Show when={instead().again}>
                {(again) => (
                  <button type="button" class="rb-btn rb-primary rb-small" onClick={() => again()()}>
                    {ctx.t("retry")}
                  </button>
                )}
              </Show>
            </div>
          }
        >
          {(current) => (
            <>
              <div class="or-pair-qr" role="img" aria-label={ctx.t("qr")} innerHTML={qr()} />
              <p class="or-num" role="timer" aria-live="off">
                {ctx.t("expires", { time: countdown(remainingSeconds(props.dialog(), now())) })}
                <button
                  type="button"
                  class="rb-btn rb-plain rb-small rb-link"
                  disabled={current().refreshing}
                  onClick={refresh}
                >
                  {ctx.t("refresh")}
                </button>
              </p>
            </>
          )}
        </Show>
      </div>
      <div class="or-pair-acts">
        <Show
          when={editing()}
          fallback={
            <>
              <Show when={ready()}>
                {(current) => (
                  <button
                    type="button"
                    class="rb-btn"
                    disabled={copyView().disabled}
                    onClick={() => dispatchCopy({ type: "copy.requested", url: current().url })}
                  >
                    {ctx.t(copyView().label)}
                  </button>
                )}
              </Show>
              <Show when={copyView().error}>
                <p class="or-bad" role="alert">
                  {ctx.t("copy.error")}
                </p>
              </Show>
              <div class="or-pair-other">
                <button type="button" class="rb-btn rb-plain rb-small rb-link" onClick={tailscale}>
                  {ctx.t("tailscale.use")}
                </button>
                <button type="button" class="rb-btn rb-plain rb-small rb-link" onClick={edit}>
                  {ctx.t("address.use")}
                </button>
              </div>
            </>
          }
        >
          <form
            class="or-pair-form"
            onSubmit={(event) => {
              event.preventDefault()
              save()
            }}
          >
            <input
              class="rb-input"
              type="url"
              dir="ltr"
              spellcheck={false}
              autocapitalize="off"
              autocomplete="off"
              ref={(element) => queueMicrotask(() => element.focus())}
              aria-label={ctx.t("address.label")}
              placeholder={ctx.t("address.placeholder")}
              value={draft()}
              onInput={(event) => {
                setDraft(event.currentTarget.value)
                setInvalid(false)
              }}
            />
            <Show when={invalid()}>
              <p class="or-bad" role="alert">
                {ctx.t("address.invalid")}
              </p>
            </Show>
            <div class="or-pair-other">
              <Show
                when={view().kind !== "choose"}
                fallback={
                  <button type="button" class="rb-btn rb-small" onClick={tailscale}>
                    {ctx.t("tailscale.use")}
                  </button>
                }
              >
                <button type="button" class="rb-btn rb-small" onClick={() => setEditing(false)}>
                  {ctx.t("common.cancel")}
                </button>
              </Show>
              <button type="submit" class="rb-btn rb-primary rb-small">
                {ctx.t("address.save")}
              </button>
            </div>
          </form>
        </Show>
      </div>
    </>
  )
}

function countdown(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}
