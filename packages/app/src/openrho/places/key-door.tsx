import { createResource, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js"
import { renderSVG } from "@openrho/util/qr"
import type { ExperimentalKeyDoorStateOutput } from "@openrho/client/promise"
import { useServerSDK } from "@/runtime/server/client"
import { Button, Picture } from "../kit"
import { ConnectedMark } from "../moment"
import { useT } from "../use-t"
import key from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-keys.svg"

const LOOK_MS = 1_000

const SIX = 6

export type DoorState = ExperimentalKeyDoorStateOutput

/** The phones that may put keys on this computer, and the way to let one in (screens pk-*). */
export function useKeyDoor() {
  const sdk = useServerSDK()

  // Only the computer itself may read it, so elsewhere there is no list and nothing to press.
  return createResource<DoorState | undefined>(() => sdk.api.experimental.keyDoor.state().catch(() => undefined))
}

type View =
  | { at: "scan"; link?: string }
  | { at: "old" }
  | { at: "digits"; left?: number }
  | { at: "answer"; digits: string }
  | { at: "over" }
  | { at: "done"; name: string }

/** A code for the phone's camera first; six digits when it has none. It is done when the phone itself said so. */
export function KeyDoorPanel(props: { close: () => void; changed: () => void }) {
  const t = useT()
  const door = useServerSDK().api.experimental.keyDoor
  const [view, setView] = createSignal<View>({ at: "scan" })
  const [typed, setTyped] = createSignal("")
  let look: ReturnType<typeof setTimeout>
  let gone = false
  // A phone let in before this opening is not the one that is meant now.
  let before: string | undefined

  const done = (name: string) => {
    setView({ at: "done", name })
    props.changed()
  }

  const read = async () => {
    const state = await door.state().catch(() => undefined)
    const now = view()

    if (gone || !state || now.at === "done" || now.at === "over") return

    if (!state.open) {
      if (state.added && (state.phones.at(-1)?.id ?? "") !== before) return state.done ? done(state.added) : undefined

      if (now.at !== "answer") setView({ at: "over" })

      return
    }

    if (now.at === "scan" && !state.link) setView({ at: "old" })
    else if (now.at === "scan") setView({ at: "scan", link: state.link })
  }

  const again = () => {
    look = setTimeout(() => void read().finally(() => gone || again()), LOOK_MS)
  }

  const open = async () => {
    setTyped("")
    setView({ at: "scan" })
    const old = await door.state().catch(() => undefined)
    before = old?.phones.at(-1)?.id ?? ""
    const state = await door.open().catch(() => undefined)

    if (gone) return
    setView(state ? { at: "scan", link: state.link } : { at: "over" })
  }

  const enter = async (digits: string) => {
    setTyped(digits)

    if (digits.length !== SIX) return
    const answer = await door.type({ digits }).catch(() => undefined)

    if (gone) return
    setTyped("")

    if (answer?.result === "allowed" && answer.answer) return setView({ at: "answer", digits: answer.answer })

    if (answer?.result === "wrong") return setView({ at: "digits", left: answer.left })
    setView({ at: "over" })
  }

  onMount(() => {
    void open()
    again()
  })
  onCleanup(() => {
    gone = true
    clearTimeout(look)

    if (view().at !== "done" && view().at !== "answer") void door.close().catch(() => undefined)
  })

  const link = () => {
    const now = view()

    return now.at === "scan" ? now.link : undefined
  }

  const camera = (
    <div class="or-row">
      <button type="button" class="rb-btn rb-plain rb-small rb-link" onClick={() => setView({ at: "digits" })}>
        {t("openrho.door.noCamera")}
      </button>
      <span class="rb-grow" />
      <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
    </div>
  )

  const head = (title: string, text: string, bad?: boolean) => (
    <div class="or-row or-nowrap">
      <Picture src={key} />
      <span class="rb-grow">
        <h3>{title}</h3>
        <p classList={{ "or-bad": bad }} role={bad ? "alert" : undefined}>
          {text}
        </p>
      </span>
    </div>
  )

  return (
    <div>
      <Switch>
        <Match when={view().at === "scan"}>
          <div class="or-card or-qr-card">
            <div class="or-qr" role="img" aria-label={t("openrho.door.code")}>
              {/* The link is a secret for one phone: it is drawn, and never written anywhere. */}
              <Show when={link()}>{(value) => <div innerHTML={renderSVG(value(), { border: 0 })} />}</Show>
            </div>
            <h3>{t("openrho.door.scan")}</h3>
            <p>{t("openrho.door.scan.text")}</p>
            {camera}
          </div>
        </Match>
        <Match when={view().at === "old"}>
          <div class="or-card or-qr-card">
            <div class="or-qr or-qr-old">
              <Button kind="primary" onClick={() => void open()}>
                {t("openrho.door.new")}
              </Button>
            </div>
            <h3>{t("openrho.door.old")}</h3>
            <p>{t("openrho.door.old.text")}</p>
            {camera}
          </div>
        </Match>
        <Match when={view().at === "digits"}>
          <div class="or-card">
            {(() => {
              const left = () => (view() as { left?: number }).left

              return (
                <Show
                  when={left() !== undefined}
                  fallback={head(t("openrho.door.digits"), t("openrho.door.digits.text"))}
                >
                  {head(t("openrho.door.digits"), t.count("openrho.door.wrong", left()!), true)}
                </Show>
              )
            })()}
            <Digits value={typed()} onInput={(value) => void enter(value)} />
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
            </div>
          </div>
        </Match>
        <Match when={view().at === "answer"}>
          <div class="or-card">
            {head(
              t("openrho.door.four", { digits: (view() as { digits: string }).digits }),
              t("openrho.door.four.text"),
            )}
            <div class="or-four-digits or-num" aria-hidden="true">
              <For each={[...(view() as { digits: string }).digits]}>{(digit) => <b>{digit}</b>}</For>
            </div>
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={props.close}>{t("openrho.moment.close")}</Button>
            </div>
          </div>
        </Match>
        <Match when={view().at === "over"}>
          <div class="or-card">
            {head(t("openrho.door.over"), t("openrho.door.over.text"))}
            <div class="or-row">
              <span class="rb-grow" />
              <Button onClick={props.close}>{t("openrho.moment.cancel")}</Button>
              <Button kind="primary" onClick={() => void open()}>
                {t("openrho.door.again")}
              </Button>
            </div>
          </div>
        </Match>
        <Match when={view().at === "done"}>
          <ConnectedMark kind="phone" />
          <div class="rb-notice rb-green" role="status">
            <span>
              <b>{t("openrho.door.done", { name: (view() as { name: string }).name })}</b> {t("openrho.door.done.text")}
            </span>
          </div>
        </Match>
      </Switch>
    </div>
  )
}

/** Six boxes that read as one field: typing goes on by itself, and a pasted number fills them all. */
function Digits(props: { value: string; onInput: (value: string) => void }) {
  const t = useT()
  const boxes: HTMLInputElement[] = []
  onMount(() => boxes[0]?.focus())

  return (
    <div class="or-six or-num" role="group" aria-label={t("openrho.door.six")}>
      <For each={[0, 1, 2, 3, 4, 5]}>
        {(index) => (
          <input
            ref={(element) => (boxes[index] = element)}
            inputmode="numeric"
            autocomplete="off"
            aria-label={t("openrho.door.digit", { number: index + 1 })}
            value={props.value[index] ?? ""}
            onFocus={(event) => event.currentTarget.select()}
            onInput={(event) => {
              const fresh = event.currentTarget.value.replace(/\D/g, "")
              const next = `${props.value.slice(0, index)}${fresh}${fresh.length > 1 ? "" : props.value.slice(index + 1)}`
              event.currentTarget.value = fresh.slice(0, 1)
              props.onInput(next.slice(0, SIX))
              boxes[Math.min(index + Math.max(fresh.length, 0), SIX - 1)]?.focus()
            }}
            onKeyDown={(event) => {
              if (event.key !== "Backspace" || event.currentTarget.value) return
              boxes[Math.max(0, index - 1)]?.focus()
            }}
          />
        )}
      </For>
    </div>
  )
}
