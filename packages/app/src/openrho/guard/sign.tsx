import { createEffect, createSignal, on, Show, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import { showToast } from "@/shell/notifications/toast"
import type { ServerSDK } from "@/runtime/server/client"
import { Glyph } from "../kit"
import { useT } from "../use-t"
import { GuardSheet } from "./choice"
import { GuardFolder } from "./folder"
import { useGuard, useNow } from "./state"
import "./guard.css"

const [asked, setAsked] = createSignal(0)

/** Opens the choice of the chat on screen: the + menu's line, and the command. */
export const openGuard = () => void setAsked((value) => value + 1)

/** Always in the chat's top line: how freely its agent works. One tap on "Just go" ends it. */
export function GuardSign(props: { sdk: ServerSDK; sessionID?: string; directory?: string }) {
  const t = useT()
  const now = useNow(10_000)

  const guard = useGuard(
    () => props.sdk,
    () => props.sessionID,
  )

  const [open, setOpen] = createSignal(false)
  createEffect(on(asked, () => setOpen(true), { defer: true }))

  const left = () => {
    const until = guard.state()?.now.until

    return until === undefined ? undefined : Math.max(1, Math.ceil((until - Math.max(now(), Date.now())) / 60_000))
  }

  const mode = () => {
    const minutes = guard.state()?.now.until

    return minutes !== undefined && minutes <= now() ? "big" : guard.state()?.now.mode
  }

  const press = () => {
    if (mode() !== "go") return setOpen(true)
    void guard.stop().then(
      () => showToast({ title: t("openrho.guard.stopped") }),
      () => showToast({ variant: "error", title: t("openrho.guard.failed") }),
    )
  }

  return (
    <Show when={mode()}>
      {(value) => (
        <>
          <GuardFolder sdk={props.sdk} directory={props.directory} />
          <button
            type="button"
            class="or-guard-sign"
            data-component="openrho-guard-sign"
            data-mode={value()}
            title={t(value() === "go" ? "openrho.guard.sign.end" : "openrho.guard.title")}
            onClick={press}
          >
            <Glyph name={value() === "go" ? "play" : value() === "ask" ? "eye" : "check"} small />
            <span>
              {value() === "go" && left()
                ? t("openrho.guard.sign.left", { count: left()! })
                : t(`openrho.guard.sign.${value()}`)}
            </span>
            <Show when={value() === "go"}>
              <Glyph name="x" small />
            </Show>
          </button>
          <Show when={open()}>
            <Portal>
              <div class="rb-app or-guard-over">
                <GuardSheet
                  mode={value()}
                  inChat={!!props.sessionID}
                  onChoose={(go) => guard.choose(go)}
                  onClose={() => setOpen(false)}
                />
              </div>
            </Portal>
          </Show>
        </>
      )}
    </Show>
  )
}

/**
 * Asked once of who comes from a version without the choice. A new person has answered it in the first start.
 * `children` is what may be asked next: only once this one is answered, so two questions never lie on each other.
 */
export function GuardFirst(props: { sdk: ServerSDK; children?: JSX.Element }) {
  const guard = useGuard(
    () => props.sdk,
    () => undefined,
  )

  const [done, setDone] = createSignal(false)

  return (
    <Show
      when={!done() && guard.state()?.chosen === false}
      fallback={<Show when={done() || guard.settled()}>{props.children}</Show>}
    >
      <GuardSheet first inChat={false} mode="big" onChoose={(go) => guard.choose(go)} onClose={() => setDone(true)} />
    </Show>
  )
}
