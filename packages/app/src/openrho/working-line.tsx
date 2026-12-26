import { createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, onMount, Show } from "solid-js"
import type { SessionMessageAssistant, SessionMessageAssistantTool } from "@openrho/client/promise"
import { Button } from "@openrho/ui/button"
import { Icon } from "@openrho/ui/icon"
import { useData } from "@openrho/session-ui/context"
import { PacedMarkdown } from "@openrho/session-ui/message-part"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { useSettings } from "@/settings/model"
import { showToast } from "@/shell/notifications/toast"
import { mount } from "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.js"
import "../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.css"
import type { WorkingNow } from "./working-now"
import { StepSign, type Sign } from "./step-sign"
import { ToolMark } from "./tool-mark"
import { ToolView } from "./tool-view"
import { createDuration, ToolSentence } from "./working-words"

/** Only thinking for this long: the person is offered a way out. */
const LONG_THOUGHT = 3 * 60_000

const orbState = (now: WorkingNow) => {
  if (now.type === "lost") return "failed"

  if (now.type === "asking" || now.type === "told") return "waiting"

  if (now.type === "answering") return "writing"

  if (now.type === "quiet") return "searching"

  if (now.type === "tool") return ["find", "search", "web"].includes(now.verb) ? "searching" : "tool"

  return "thinking"
}

/** What the agent does this moment, as a sign; a wait has none. */
const signOf = (now: WorkingNow): Sign | undefined => {
  if (now.type === "tool") return now.verb

  if (now.type === "thinking") return "think"

  if (now.type === "asking") return now.what === "approval" ? "may" : "askYou"

  return undefined
}

/** The last line of a working chat: what happens this moment and since when, and the thought being written. */
export function WorkingLine(props: {
  now: WorkingNow
  sessionID: string
  /** The turn, for choices that last as long as it does. */
  turnID: string
  step?: SessionMessageAssistant
}) {
  const language = useLanguage()
  const settings = useSettings()
  const duration = createDuration()
  const server = useServer()
  const data = useData()
  const id = createUniqueId()
  const [clock, setClock] = createSignal(Date.now())
  const timer = setInterval(() => setClock(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  createEffect(on([() => props.now.type], () => setClock(Date.now())))

  const passed = createMemo(() =>
    "since" in props.now && props.now.since !== undefined ? Math.max(0, clock() - props.now.since) : 0,
  )

  const numbers = () => {
    const now = props.now

    if (now.type === "lost" || now.type === "quiet") return ""
    const number = (value: number) => new Intl.NumberFormat(language.intl()).format(value)

    return [
      passed() >= 1000 ? duration(passed()) : undefined,
      now.type === "thinking" && now.words
        ? language.plural("openrho.words", now.words, { shown: number(now.words) })
        : undefined,
      now.type === "tool" && now.lines
        ? language.plural("openrho.lines", now.lines, { shown: number(now.lines) })
        : undefined,
    ]
      .filter(Boolean)
      .map((value) => `, ${value}`)
      .join("")
  }

  const words = () => {
    const now = props.now

    if (now.type === "tool") return <ToolSentence tense="now" words={now} />

    if (now.type === "told") return now.text

    if (now.type === "asking")
      return language.t(now.what === "approval" ? "openrho.now.approval" : "openrho.now.question")

    if (now.type === "quiet") return language.t("openrho.now.quiet", { time: duration(passed()) })

    return language.t(`openrho.now.${now.type}`)
  }

  const thought = createMemo(() => {
    const last = props.step?.content.at(-1)

    return settings.general.thinking() !== "hidden" && props.now.type === "thinking" && last?.type === "reasoning"
      ? last
      : undefined
  })

  // Opened or closed by hand holds for the whole chat view, thought after thought.
  const [chosen, setChosen] = createSignal<boolean>()
  const thoughtOpen = () => chosen() ?? settings.general.thinking() === "open"

  // The step in progress opens on what came back so far; the next one starts closed.
  const running = createMemo(() =>
    props.now.type === "tool"
      ? props.step?.content.findLast(
          (part): part is SessionMessageAssistantTool => part.type === "tool" && part.state.status === "running",
        )
      : undefined,
  )

  // What the open part shows, kept while it closes: it may ask once more, and `Show`'s own value then throws.
  const lastTool = createMemo<ReturnType<typeof running>>((last) => running() ?? last)
  const lastText = createMemo((last: string) => thought()?.text.trim() || last, "")
  const [shown, setShown] = createSignal<string>()
  const openable = () => !!running() || !!thought()?.text.trim()
  const open = () => openable() && (running() ? running()?.id === shown() : thoughtOpen())
  const toggle = () => (running() ? setShown(open() ? undefined : running()?.id) : setChosen(!thoughtOpen()))
  const [quieted, setQuieted] = createSignal<string>()

  // As the server decides it (`Variant.lower`): there is a level below the one in use.
  const canThinkLess = () => {
    const used = props.step?.model
    const model = used && data.store.provider?.all.get(used.providerID)?.models[used.id]
    const level = !used?.variant || used.variant === "default" ? model?.defaultVariant : used.variant

    return !!level && Object.keys(model?.variants ?? {}).indexOf(level) > 0
  }

  const rethink = (think: "answer" | "less") => {
    setQuieted(props.turnID)
    void server.ctx.sdk.api.session.interrupt({ sessionID: props.sessionID, think }).catch((error: unknown) => {
      setQuieted(undefined)
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      })
    })
  }

  // The newest words stay in view, unless the person scrolled up to read.
  let box: HTMLDivElement | undefined
  let following = true
  createEffect(
    on([() => thought()?.text, thoughtOpen], () => {
      requestAnimationFrame(() => {
        if (box && following) box.scrollTop = box.scrollHeight
      })
    }),
  )

  let place!: HTMLSpanElement
  let tools = 0
  let orb: ReturnType<typeof mount> | undefined
  onMount(() => {
    orb = mount(place, {
      state: orbState(props.now),
      size: 28,
      label: false,
      still: document.documentElement.dataset.motion === "reduce",
    })
  })
  createEffect(
    on(
      () => [orbState(props.now), props.now.type === "tool" ? props.now.since : undefined] as const,
      ([state, since]) => orb?.update({ state, tools: since === undefined ? tools : ++tools }),
      { defer: true },
    ),
  )
  onCleanup(() => orb?.destroy())

  return (
    <div data-component="openrho-working" data-tone={props.now.type}>
      <button
        type="button"
        data-slot="openrho-working-line"
        disabled={!openable()}
        aria-expanded={openable() ? open() : undefined}
        aria-controls={open() ? id : undefined}
        onClick={toggle}
      >
        <span ref={place} data-slot="openrho-working-orb" aria-hidden="true" />
        <Show when={signOf(props.now)}>
          {(step) => <StepSign step={step()} running={props.now.type !== "asking"} />}
        </Show>
        <Show when={props.now.type === "tool" && props.now.mark}>{(mark) => <ToolMark mark={mark()} />}</Show>
        <span
          data-slot="openrho-working-words"
          classList={{ "rb-shimmer": !["quiet", "lost", "asking", "told"].includes(props.now.type) }}
          role={props.now.type === "quiet" ? undefined : "status"}
        >
          {words()}
        </span>
        <span data-slot="openrho-working-numbers" aria-hidden="true">
          {numbers()}
        </span>
        <Show when={openable()}>
          <Icon name="chevron-down" size="small" />
        </Show>
      </button>
      <Show when={open() && !!running()}>
        <div id={id} data-slot="openrho-step-detail">
          <ToolView tool={lastTool()!} />
        </div>
      </Show>
      <Show when={open() && !!thought()?.text.trim()}>
        <div
          id={id}
          ref={(element) => {
            box = element
            following = true
          }}
          data-slot="openrho-working-thought"
          onScroll={(event) => {
            const element = event.currentTarget
            following = element.scrollHeight - element.scrollTop - element.clientHeight < 24
          }}
        >
          <PacedMarkdown text={lastText()} cacheKey={`${props.step?.id}:live`} streaming />
        </div>
      </Show>
      <Show when={props.now.type === "thinking" && passed() >= LONG_THOUGHT && quieted() !== props.turnID}>
        <div data-slot="openrho-working-offer">
          <span>{language.t("openrho.now.long")}</span>
          <Button size="small" variant="neutral" onClick={() => rethink("answer")}>
            {language.t("openrho.now.long.answer")}
          </Button>
          <Show when={canThinkLess()}>
            <Button size="small" variant="neutral" onClick={() => rethink("less")}>
              {language.t("openrho.now.long.less")}
            </Button>
          </Show>
          <Button size="small" variant="neutral" onClick={() => setQuieted(props.turnID)}>
            {language.t("openrho.now.long.keep")}
          </Button>
        </div>
      </Show>
      <Show when={props.now.type === "lost"}>
        <div data-slot="openrho-working-offer">
          <span>{language.t("openrho.now.lost.note")}</span>
        </div>
      </Show>
    </div>
  )
}
