import { createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js"
import { Button } from "@/openrho/kit"
import { useT } from "@/openrho/use-t"
import { usePlatform } from "@/runtime/platform/platform"
import { bytesToBase64 } from "@openrho/util/base64"
import { asking, blocked, stopLooking, type Shareable } from "./looking"
import { refuseWanted, wanted } from "./confirm"

// The panel comes up while a hand may be moving: nothing is chosen in its first moment, as on the other cards.
const SETTLE_MS = 700

/** A small panel over the app that takes the keyboard and closes on Escape. */
function Panel(props: {
  title: string
  close: () => void
  children: (settled: (act: () => void) => void) => JSX.Element
}) {
  const shown = Date.now()
  let panel!: HTMLElement

  const settled = (act: () => void) => {
    if (Date.now() - shown >= SETTLE_MS) act()
  }

  onMount(() => panel.focus())

  return (
    <section
      ref={panel}
      class="or-sight"
      role="dialog"
      aria-label={props.title}
      tabIndex={-1}
      onKeyDown={(event) => {
        // In a talk Space means holding to talk: a card's button takes Enter or a click only.
        if (event.key === " ") return event.preventDefault()
        if (event.key !== "Escape") return
        event.preventDefault()
        event.stopPropagation()
        settled(props.close)
      }}
    >
      <h2>{props.title}</h2>
      {props.children(settled)}
    </section>
  )
}

const picture = (window: Shareable) => `data:image/png;base64,${bytesToBase64(window.thumbnail)}`

/**
 * "May I look?" about the window in front of the person, shown as it is now. The others are listed only when asked
 * for.
 */
function Question(props: { windows: readonly Shareable[]; answer: (window: Shareable | null) => void }) {
  const t = useT()
  const [others, setOthers] = createSignal(false)
  // The list comes front to back, and ours are not in it.
  const front = () => props.windows[0]!

  return (
    <Panel title={t("openrho.talk.look.ask")} close={() => props.answer(null)}>
      {(settled) => (
        <>
          <Show
            when={others()}
            fallback={
              <figure class="or-sight-front">
                <img src={picture(front())} alt={front().name} />
                <figcaption class="rb-ell">{front().name}</figcaption>
              </figure>
            }
          >
            <ul>
              <For each={props.windows}>
                {(window) => (
                  <li>
                    <button type="button" onClick={() => settled(() => props.answer(window))}>
                      <img src={picture(window)} alt="" />
                      <span>{window.name}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <p>{t("openrho.talk.look.detail")}</p>
          <div class="or-sight-answers">
            <Show when={!others()}>
              <Button kind="primary" small onClick={() => settled(() => props.answer(front()))}>
                {t("openrho.talk.look.this")}
              </Button>
              <Show when={props.windows.length > 1}>
                <Button small onClick={() => settled(() => setOthers(true))}>
                  {t("openrho.talk.look.other")}
                </Button>
              </Show>
            </Show>
            <Button small onClick={() => settled(() => props.answer(null))}>
              {t("openrho.talk.look.no")}
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}

const ACTS = {
  send: { title: "openrho.talk.act.send", yes: "openrho.talk.act.send.yes" },
  stop: { title: "openrho.talk.act.stop", yes: "openrho.talk.act.stop.yes" },
  start: { title: "openrho.talk.act.start", yes: "openrho.talk.act.start.yes" },
  answer: { title: "openrho.talk.act.answer", yes: "openrho.talk.act.answer.yes" },
} as const

/** What the talk is about to do in the person's name: the chat and the exact words, all of them. */
function Act(props: { act: NonNullable<ReturnType<typeof wanted>> }) {
  const t = useT()

  return (
    <Panel title={t(ACTS[props.act.kind].title)} close={() => props.act.answer(false)}>
      {(settled) => (
        <>
          <p>{props.act.chat}</p>
          <Show when={props.act.words}>
            <blockquote>{props.act.words}</blockquote>
          </Show>
          <div class="or-sight-answers">
            <Button kind="primary" small onClick={() => settled(() => props.act.answer(true))}>
              {t(ACTS[props.act.kind].yes)}
            </Button>
            <Button small onClick={() => settled(() => props.act.answer(false))}>
              {t("openrho.talk.look.no")}
            </Button>
          </div>
        </>
      )}
    </Panel>
  )
}

/** The question whether he may look, or why he cannot, and what waits for a yes before the talk does it. */
export function LookPanel() {
  const t = useT()
  const platform = usePlatform()

  // The pick holds for this talk only.
  onCleanup(stopLooking)
  onCleanup(refuseWanted)

  return (
    <>
      <Show when={wanted()} keyed>
        {(act) => <Act act={act} />}
      </Show>
      <Show when={asking()} keyed>
        {(question) => <Question windows={question.windows} answer={question.answer} />}
      </Show>
      <Show when={blocked()}>
        <Panel title={t("openrho.talk.look.blocked")} close={stopLooking}>
          {(settled) => (
            <>
              <p>{t("openrho.talk.look.blocked.detail")}</p>
              <Button small onClick={() => settled(() => void platform.sharedWindows?.settings())}>
                {t("openrho.talk.look.settings")}
              </Button>
              <Button small onClick={() => settled(stopLooking)}>
                {t("openrho.talk.look.close")}
              </Button>
            </>
          )}
        </Panel>
      </Show>
    </>
  )
}
