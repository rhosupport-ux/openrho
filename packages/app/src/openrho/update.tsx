import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { Portal } from "solid-js/web"
import type { IpcClient } from "@openrho/plugin/gui"
import { Updater } from "@openrho/plugin/gui/updater"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { createIpcClients } from "@/runtime/plugin/ipc"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { mount } from "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.js"
import "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.css"
import { updateKind } from "./update-model"

/** So long all chats must be done: the next queued message starts right after the one before it. */
const CALM = 3000

type Client = Pick<IpcClient<typeof Updater.spec>, "state" | "install">

export type OpenRhoUpdate = ReturnType<typeof createUpdate>

/** The window's Update button, over the updater and the chats that run on this computer. */
export function useOpenRhoUpdate() {
  const ipcs = createIpcClients(usePlatform().plugins)
  onCleanup(ipcs.dispose)
  const servers = useServers()
  const global = useGlobal()

  return createUpdate({
    updater: () => ipcs.typed(Updater),
    // The restart ends this app's own engine; a chat on another machine goes on.
    working: () =>
      servers.list.some(
        (conn) =>
          conn.type === "sidecar" && !!global.serverCtx(ServerConnection.key(conn))?.data.session.active().length,
      ),
  })
}

export function createUpdate(input: { updater: () => Client | undefined; working: () => boolean; calm?: number }) {
  // Both name the version they are about, so a newer one starts afresh.
  const [waiting, setWaiting] = createSignal<string>()
  const [failed, setFailed] = createSignal<string>()

  const version = createMemo(() => {
    const state = input.updater()?.state()

    return state && "version" in state ? state.version : undefined
  })

  const kind = createMemo(() =>
    updateKind({
      state: input.updater()?.state(),
      working: input.working(),
      waiting: !!version() && waiting() === version(),
      failed: !!version() && failed() === version(),
    }),
  )

  const install = () => {
    const target = version()
    setWaiting(undefined)
    setFailed(undefined)
    void input
      .updater()
      ?.install()
      .catch(() => setFailed(target))
  }

  createEffect(() => {
    if (kind() !== "wait" || input.working()) return
    const timer = setTimeout(install, input.calm ?? CALM)
    onCleanup(() => clearTimeout(timer))
  })

  return {
    kind,
    version,
    press() {
      const now = kind()

      if (now === "busy") return void setWaiting(version())

      if (now === "wait") return void setWaiting(undefined)

      if (now && now !== "now") install()
    },
  }
}

function useWords(update: OpenRhoUpdate) {
  const language = useLanguage()
  const platform = usePlatform()

  return () => {
    const kind = update.kind()

    if (!kind || kind === "now") return undefined

    return {
      kind,
      title: language.t(`openrho.update.${kind}`, { version: update.version() ?? "" }),
      note: language.t(`openrho.update.${kind}.note`, { version: platform.version ?? "" }),
      short: language.t(
        kind === "wait" || kind === "failed" || kind === "download"
          ? `openrho.update.${kind}.short`
          : "openrho.update.short",
      ),
    }
  }
}

/** Under New chat, only while there is something to install. */
export function OpenRhoUpdateButton(props: { update: OpenRhoUpdate }) {
  const words = useWords(props.update)

  return (
    <Show when={words()}>
      {(words) => (
        <button type="button" class="openrho-update"
          classList={{ "rb-metal": !["wait", "failed"].includes(words().kind) }}
          data-kind={words().kind} onClick={() => props.update.press()}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M12 4v11" />
            <path d="M7.5 10.5L12 15l4.5-4.5" />
            <path d="M5 19.5h14" />
          </svg>
          <span aria-live="polite">
            <b>{words().title}</b> <small>{words().note}</small>
          </span>
        </button>
      )}
    </Show>
  )
}

/** The same button in the title strip of a window too narrow for the side bar. */
export function OpenRhoUpdatePill(props: { update: OpenRhoUpdate }) {
  const words = useWords(props.update)

  return (
    <Show when={words()}>
      {(words) => (
        <button
          type="button"
          class="openrho-update-pill"
          classList={{ "rb-metal": !["wait", "failed"].includes(words().kind) }}
          data-kind={words().kind}
          aria-label={`${words().title}. ${words().note}`}
          onClick={() => props.update.press()}
        >
          {words().short}
        </button>
      )}
    </Show>
  )
}

/** Over the whole window while the update installs: the app closes and opens again from here. */
export function OpenRhoUpdating(props: { update: OpenRhoUpdate }) {
  const language = useLanguage()

  return (
    <Show when={props.update.kind() === "now"}>
      <Portal>
        <div class="rb-app openrho-updating" data-component="openrho-updating" role="status">
          <Orb />
          <h1>{language.t("openrho.updating")}</h1>
          <p>{language.t("openrho.updating.note")}</p>
        </div>
      </Portal>
    </Show>
  )
}

function Orb() {
  let place!: HTMLSpanElement
  onMount(() => {
    const orb = mount(place, {
      state: "tool",
      size: 96,
      label: false,
      still: document.documentElement.dataset.motion === "reduce",
    })

    onCleanup(() => orb.destroy())
  })

  return <span ref={place} aria-hidden="true" />
}
