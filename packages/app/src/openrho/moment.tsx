import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { mount } from "../../vendor/rhobear-design/parts/success-moment/success-moment.js"
import "../../vendor/rhobear-design/motion/motion.css"
import "../../vendor/rhobear-design/parts/success-moment/success-moment.css"
import { Button, Sheet } from "./kit"
import { useT } from "./use-t"

/** What can connect for the first time; its first time is the big one. */
export type Kind = "provider" | "phone" | "connector" | "server" | "machine"

const FIRST = "openrho.connected."

/** Whether this kind of thing connects for the first time on this computer. Asking says that it did. */
export function firstTime(kind: Kind) {
  try {
    if (localStorage.getItem(FIRST + kind)) return false
    localStorage.setItem(FIRST + kind, "1")

    return true
  } catch {
    return false
  }
}

/**
 * Something connected and no sheet of ours shows it: the circle closes in the middle of the window, above everything.
 * It lets every press through and goes by itself.
 */
export function celebrate(what: { kind: Kind; title: string; proof?: string }) {
  const place = document.createElement("div")
  place.className = "or-celebrate"
  // A dialog hides the page behind it from screen readers; this one is still to be heard.
  place.setAttribute("data-live-announcer", "")
  document.body.append(place)

  const moment = mount(place, {
    steps: 1,
    words: { forming: what.title, done: what.title, failed: what.title },
    onDone: () => {
      moment.destroy()
      place.remove()
    },
  })
  moment.start()
  moment.succeed({ size: firstTime(what.kind) ? "big" : "small", proof: what.proof })
}

/** The circle alone, where the page itself says what connected: it closes, and the check stays. */
export function ConnectedMark(props: { kind: Kind }) {
  let place!: HTMLDivElement

  onMount(() => {
    const moment = mount(place, { steps: 1, words: { forming: "", done: "", failed: "" } })
    moment.start()
    moment.succeed({ size: firstTime(props.kind) ? "big" : "small" })
    onCleanup(() => moment.destroy())
  })

  return <div class="or-connected" aria-hidden="true" ref={place} />
}

/** The person closed the sheet, so nothing is said about it any more. */
export class Quit extends Error {}

export interface Connecting {
  readonly kind: Kind
  readonly name: string
  /** The words of each real step. */
  readonly steps: readonly string[]
  readonly words?: { readonly forming?: string; readonly done?: string; readonly failed?: string }
  /**
   * Does it. `step(n)` is called after n steps really happened; the answer is what proves it ("14 tools ready"). An
   * error's message is the one sentence the person reads.
   */
  readonly run: (step: (done: number) => void, signal: AbortSignal) => Promise<string>
}

/** A circle that grows with every real step and closes into a check once the connection is proven. */
export function ConnectingSheet(props: { what: Connecting; onDone: () => void; onClose: () => void }) {
  const t = useT()
  const [failed, setFailed] = createSignal(false)
  const [raw, setRaw] = createSignal<string>()
  const [proven, setProven] = createSignal(false)
  let place!: HTMLDivElement
  let moment: ReturnType<typeof mount> | undefined
  let quit = new AbortController()

  const start = () => {
    quit.abort()
    quit = new AbortController()
    const { signal } = quit
    setFailed(false)
    setRaw(undefined)
    moment?.start()
    void props.what
      .run((done) => signal.aborted || moment?.step(done), signal)
      .then(
        (proof) => {
          if (signal.aborted) return
          setProven(true)
          moment?.succeed({ size: firstTime(props.what.kind) ? "big" : "small", proof })
        },
        (error: unknown) => {
          if (signal.aborted || error instanceof Quit) return
          setFailed(true)
          setRaw(error instanceof Error && typeof error.cause === "string" ? error.cause : undefined)
          moment?.fail(error instanceof Error ? error.message : String(error))
        },
      )
  }

  onMount(() => {
    moment = mount(place, {
      name: props.what.name,
      steps: [...props.what.steps],
      words: {
        forming: t("openrho.moment.forming"),
        done: t("openrho.moment.done"),
        failed: t("openrho.moment.failed"),
        ...props.what.words,
      },
      onDone: () => props.onDone(),
    })
    start()
  })
  onCleanup(() => {
    quit.abort()
    moment?.destroy()
  })

  return (
    <Sheet label={props.what.name} onClose={() => (proven() ? undefined : props.onClose())}>
      <div class="or-moment" ref={place} />
      <Show when={raw()}>
        <details>
          <summary>{t("openrho.conn.details")}</summary>
          <code class="or-raw">{raw()}</code>
        </details>
      </Show>
      <div class="or-row or-moment-row" classList={{ "or-hidden": proven() }}>
        <Button onClick={() => props.onClose()}>
          {t(failed() ? "openrho.moment.close" : "openrho.moment.cancel")}
        </Button>
        <Show when={failed()}>
          <Button kind="primary" onClick={start}>
            {t("openrho.moment.again")}
          </Button>
        </Show>
      </div>
    </Sheet>
  )
}
