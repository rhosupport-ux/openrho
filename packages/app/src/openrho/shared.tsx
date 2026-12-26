import { createSignal, Show, type JSX, type ParentProps } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerProvider } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { SignInButton } from "./account"
import { Loading } from "./kit"
import type { Status } from "./panel-model"
import { useT } from "./use-t"
import { writeClipboardText } from "./clipboard"

/** The pieces the places and the older panels share. */

export function Tag(props: { status: Status }) {
  const t = useT()

  return (
    <span class="rb-tag" classList={{ ["rb-" + props.status.tone]: true }}>
      {t(props.status.key, props.status.params)}
    </span>
  )
}

export function Chevron() {
  return (
    <svg
      class="openrho-chev"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  )
}

/** One row of a card (rb-li). With onClick it is a button that opens something, with the chevron on its right. */
export function Row(
  props: ParentProps<{
    icon?: string
    letter?: string
    title: string
    detail?: string
    onClick?: () => void
    label?: string
  }>,
) {
  const body = () => (
    <>
      <Show when={props.icon}>{(icon) => <img class="rb-ic" src={icon()} alt="" />}</Show>
      <Show when={props.letter}>
        {(letter) => (
          <span class="rb-avatar openrho-avatar" aria-hidden="true">
            {letter()}
          </span>
        )}
      </Show>
      <div class="rb-grow openrho-row-copy">
        <b>{props.title}</b>
        <Show when={props.detail}>
          <small>{props.detail}</small>
        </Show>
      </div>
      {props.children}
    </>
  )

  return (
    <Show when={props.onClick} fallback={<div class="rb-li openrho-panel-row">{body()}</div>}>
      <button
        type="button"
        class="rb-li openrho-panel-row openrho-row-link"
        aria-label={props.label}
        onClick={() => props.onClick?.()}
      >
        {body()}
        <Chevron />
      </button>
    </Show>
  )
}

export function Group(props: ParentProps<{ title?: string; right?: string }>) {
  return (
    <section class="openrho-panel-group">
      <Show when={props.title}>
        <div class="openrho-group-head">
          <span class="rb-label">{props.title}</span>
          <Show when={props.right}>
            <small class="rb-muted">{props.right}</small>
          </Show>
        </div>
      </Show>
      <div class="rb-card">{props.children}</div>
    </section>
  )
}

export function Notice(props: { text: string; retry?: () => void }) {
  const t = useT()

  return (
    <div class="rb-card rb-pad openrho-panel-actions" role="alert">
      <span class="rb-grow">{props.text}</span>
      <Show when={props.retry}>
        <button class="rb-btn rb-small" type="button" onClick={() => props.retry?.()}>
          {t("openrho.panel.retry")}
        </button>
      </Show>
    </div>
  )
}

/** Asks for the RHOBEAR sign-in with the button that does it; `text` says what signing in is for here. */
export function SignedOut(props: { text: string }) {
  return (
    <div class="rb-card rb-pad openrho-panel-actions" data-component="openrho-signed-out">
      <span class="rb-grow">{props.text}</span>
      <SignInButton />
    </div>
  )
}

export function Outbound() {
  return <span aria-hidden="true"> ↗</span>
}

export function useCopy() {
  const platform = usePlatform()
  const t = useT()
  const [message, setMessage] = createSignal("")

  const copy = async (value: string) => {
    try {
      if (platform.writeClipboardText) await platform.writeClipboardText(value)
      else await writeClipboardText(value)
      setMessage(t("openrho.panel.copied"))
    } catch {
      setMessage(t("openrho.panel.copyFailed"))
    }
  }

  return { copy, message }
}

/** This computer's service: it holds the RHOBEAR sign-in and makes every account call. */
export function LocalAccount(props: ParentProps<{ own?: boolean }>) {
  const servers = useServers()
  const global = useGlobal()
  const t = useT()

  // Add-ons run on this computer, so they go to the app's own server, whichever server the window is looking at.
  const local = () =>
    (props.own ? servers.list.find((conn) => conn.type === "sidecar") : undefined) ??
    servers.list.find((conn) => servers.current(conn))

  return (
    <Show when={local()} keyed fallback={<Notice text={t("openrho.panel.offline")} />}>
      {(conn) => (
        <Show
          when={global.serverCtx(ServerConnection.key(conn))}
          fallback={
            <Show when={global.serverSignedOut(ServerConnection.key(conn))} fallback={<Loading rows={2} />}>
              <Notice text={t("openrho.panel.locked")} />
            </Show>
          }
        >
          <ServerProvider conn={conn} signedOut={<Notice text={t("openrho.panel.locked")} />}>
            {props.children}
          </ServerProvider>
        </Show>
      )}
    </Show>
  )
}

export function useRhobear(): ReturnType<typeof useServerSDK>["api"]["experimental"]["rhobear"] {
  return useServerSDK().api.experimental.rhobear
}

/** A read of the account, where null means signed out. */
export function Account<V>(props: {
  read: V | null | undefined
  error: unknown
  failed: string
  retry: () => void
  /** What this part of the account shows with nobody signed in. */
  signedOut: JSX.Element
  children: (value: V) => JSX.Element
}) {
  return (
    <Show when={!props.error} fallback={<Notice text={props.failed} retry={props.retry} />}>
      <Show when={props.read !== undefined} fallback={<Loading rows={3} />}>
        <Show when={props.read} fallback={props.signedOut}>
          {(value) => <>{props.children(value())}</>}
        </Show>
      </Show>
    </Show>
  )
}
