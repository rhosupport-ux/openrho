import type { Guard } from "@openrho/schema/guard"
import { createSignal, For, onCleanup, Show } from "solid-js"
import { Button, Sheet, Tag } from "../kit"
import { useT } from "../use-t"
import { HOUR, type GuardChoice } from "./state"
import "./guard.css"

const MODES = ["ask", "big", "go"] as const

const STILL = ["money", "live", "wipe", "send"] as const

const HOLD_MS = 1200

/** Arrows move among the choices and wrap. They pick nothing: a permission changes only by Enter or a press. */
function walk(event: KeyboardEvent & { currentTarget: HTMLElement }) {
  const step = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : ["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 0

  if (!step) return
  const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')]
  const here = choices.findIndex((choice) => choice === document.activeElement)

  if (here < 0) return
  event.preventDefault()
  choices[(here + step + choices.length) % choices.length]?.focus()
}

/** The three ways an agent may work, one of them picked. */
export function GuardModes(props: { mode: Guard.Mode; onPick: (mode: Guard.Mode) => void; disabled?: boolean }) {
  const t = useT()

  return (
    <div class="rb-app or-guard-modes" role="radiogroup" aria-label={t("openrho.guard.title")} onKeyDown={walk}>
      <For each={MODES}>
        {(mode) => (
          <button
            type="button"
            role="radio"
            data-mode={mode}
            aria-checked={props.mode === mode}
            disabled={props.disabled}
            onClick={() => props.onPick(mode)}
          >
            <i />
            <b>{t(`openrho.guard.mode.${mode}`)}</b>
            <Show when={mode === "big"}>
              <Tag>{t("openrho.guard.recommended")}</Tag>
            </Show>
            <p>{t(`openrho.guard.mode.${mode}.text`)}</p>
          </button>
        )}
      </For>
    </div>
  )
}

export type Go = { choice: GuardChoice; everywhere: boolean }

/** What "Just go" means, for how long, and a button that has to be held: nobody switches it on by a stray click. */
export function JustGo(props: { inChat: boolean; busy?: boolean; onGo: (go: Go) => void }) {
  const t = useT()
  const spans = () => (props.inChat ? (["chat", "hour", "open"] as const) : (["hour", "open"] as const))
  const [span, setSpan] = createSignal<"chat" | "hour" | "open">()
  const [allow, setAllow] = createSignal<readonly Guard.Still[]>([])
  const picked = () => span() ?? spans()[0]

  const go = () => {
    if (picked() === "chat") return props.onGo({ choice: { mode: "go" }, everywhere: false })

    if (picked() === "hour") return props.onGo({ choice: { mode: "go", until: Date.now() + HOUR }, everywhere: true })
    props.onGo({ choice: { mode: "go", allow: [...allow()] }, everywhere: true })
  }

  return (
    <div class="rb-app or-guard-go">
      <ul>
        <For each={["delete", "send", "money", "servers", "talk"] as const}>
          {(line) => <li>{t(`openrho.guard.go.${line}`)}</li>}
        </For>
      </ul>
      <div class="or-guard-scopes" role="radiogroup" aria-label={t("openrho.guard.go.howLong")}>
        <For each={spans()}>
          {(value) => (
            <button type="button" role="radio" aria-checked={picked() === value} onClick={() => setSpan(value)}>
              <i />
              {t(`openrho.guard.go.${value}`)}
              <small>{t(`openrho.guard.go.${value}.more`)}</small>
            </button>
          )}
        </For>
      </div>
      <Show when={picked() === "open"}>
        <div class="or-guard-still">
          <b>{t("openrho.guard.still")}</b>
          <p>{t("openrho.guard.still.text")}</p>
          <For each={STILL}>
            {(item) => (
              <label>
                <input
                  type="checkbox"
                  checked={allow().includes(item)}
                  onChange={(event) =>
                    setAllow(
                      event.currentTarget.checked ? [...allow(), item] : allow().filter((value) => value !== item),
                    )
                  }
                />
                {t(`openrho.guard.still.${item}`)}
              </label>
            )}
          </For>
        </div>
      </Show>
      <Hold text={t("openrho.guard.go.hold")} disabled={props.busy} onDone={go} />
    </div>
  )
}

function Hold(props: { text: string; disabled?: boolean; onDone: () => void }) {
  const [held, setHeld] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  const start = () => {
    if (props.disabled || held()) return
    setHeld(true)
    timer = setTimeout(() => {
      setHeld(false)
      props.onDone()
    }, HOLD_MS)
  }

  const stop = () => {
    clearTimeout(timer)
    setHeld(false)
  }

  onCleanup(stop)

  return (
    <button
      type="button"
      class="or-guard-hold"
      data-held={held() ? "" : undefined}
      disabled={props.disabled}
      onPointerDown={(event) => event.button === 0 && start()}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onBlur={stop}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Enter") return
        event.preventDefault()

        if (!event.repeat) start()
      }}
      onKeyUp={stop}
    >
      <span>{props.text}</span>
    </button>
  )
}

/** The choice over the chat, with "Just go" as its second page. */
export function GuardSheet(props: {
  mode: Guard.Mode
  /** Chosen for this chat; otherwise for every chat. */
  inChat: boolean
  /** Shown once to who has never chosen: closing it keeps the recommended one. */
  first?: boolean
  onChoose: (go: Go) => Promise<void>
  onClose: () => void
}) {
  const t = useT()
  const [page, setPage] = createSignal<"modes" | "go">("modes")
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const [mode, setMode] = createSignal<Guard.Mode>()

  const choose = async (go: Go) => {
    if (busy()) return
    setBusy(true)
    setFailed(false)

    const kept = await props.onChoose(go).then(
      () => true,
      () => false,
    )

    setBusy(false)

    if (kept) props.onClose()
    else setFailed(true)
  }

  const pick = (value: Guard.Mode) => {
    if (value === "go") return setPage("go")

    // The first time nothing is taken until the person says so.
    if (props.first) return setMode(value)
    void choose({ choice: { mode: value }, everywhere: !props.inChat })
  }

  const close = () => {
    if (props.first && !busy()) void choose({ choice: { mode: mode() ?? props.mode }, everywhere: true })
    else props.onClose()
  }

  return (
    <Sheet wide guard label={t("openrho.guard.title")} onClose={close}>
      <Show
        when={page() === "modes"}
        fallback={
          <>
            <h2>{t("openrho.guard.go.title")}</h2>
            <JustGo inChat={props.inChat} busy={busy()} onGo={(go) => void choose(go)} />
            <Button kind="plain" onClick={() => setPage("modes")}>
              {t("openrho.guard.back")}
            </Button>
          </>
        }
      >
        <h2>{t("openrho.guard.title")}</h2>
        <GuardModes mode={mode() ?? props.mode} disabled={busy()} onPick={pick} />
        <Show when={props.first}>
          <p class="or-guard-note">{t("openrho.guard.belt")}</p>
        </Show>
        <p class="or-guard-note">
          {t(props.first ? "openrho.guard.only" : props.inChat ? "openrho.guard.thisChat" : "openrho.guard.everyChat")}
        </p>
        <Show when={props.first}>
          <Button kind="primary" disabled={busy()} onClick={close}>
            {t("openrho.guard.done")}
          </Button>
        </Show>
      </Show>
      <Show when={failed()}>
        <p role="alert">{t("openrho.guard.failed")}</p>
      </Show>
    </Sheet>
  )
}
