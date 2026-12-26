import type { ModelRef } from "@openrho/client/promise"
import { useI18n } from "@openrho/ui/context/i18n"
import { type Accessor, createEffect, createMemo, createSignal, on, onCleanup, Show } from "solid-js"
import { createCopyFeedback } from "../components/copy"
import { useData } from "../context/data"
import { spent, type Thought } from "./thought-time"

/** What a row of thoughts says: Thinking and the seconds so far, then how long they took together. */
export function createThoughtTitle(thoughts: Accessor<Thought[]>, streaming: Accessor<boolean>) {
  const i18n = useI18n()
  const [now, setNow] = createSignal(Date.now())

  createEffect(
    on(streaming, (live) => {
      if (!live) return
      setNow(Date.now())
      const timer = setInterval(() => setNow(Date.now()), 1000)
      onCleanup(() => clearInterval(timer))
    }),
  )

  const seconds = createMemo(() => {
    const times = thoughts().map(
      (thought) => spent(thought) ?? (streaming() && thought.time ? Math.max(0, now() - thought.time.created) : undefined),
    )

    if (times.length === 0 || times.includes(undefined)) return undefined
    const total = times.reduce<number>((sum, time) => sum + (time ?? 0), 0) / 1000

    // Counting up shows whole seconds that have passed.
    return streaming() ? Math.floor(total) : Math.round(total)
  })

  const duration = () => {
    const total = seconds()

    if (total === undefined) return undefined
    const numfmt = new Intl.NumberFormat(i18n.locale())

    if (total < 60) return i18n.t("ui.message.duration.seconds", { count: numfmt.format(total) })

    return i18n.t("ui.message.duration.minutesSeconds", {
      minutes: numfmt.format(Math.floor(total / 60)),
      seconds: numfmt.format(total % 60),
    })
  }

  return {
    title: () => {
      if (streaming()) return i18n.t("ui.sessionTurn.status.thinking")
      const value = duration()

      return value === undefined ? i18n.t("ui.message.thought") : i18n.t("ui.message.thoughtFor", { duration: value })
    },
    /** Beside Thinking only; a finished title has its time in it. */
    elapsed: () => (streaming() ? duration() : undefined),
  }
}

/** Under opened thoughts: what the maker held back, and the thoughts to copy. */
export function ThoughtFooter(props: { thoughts: Thought[]; streaming: boolean; model?: ModelRef }) {
  const i18n = useI18n()
  const data = useData()
  const copy = createCopyFeedback()

  const text = () =>
    props.thoughts
      .map((thought) => thought.text.trim())
      .filter(Boolean)
      .join("\n\n")

  const note = () => {
    if (!text()) return i18n.t("ui.message.thoughtNotShared")
    const provider = props.model && data.store.provider?.all.get(props.model.providerID)
    const model = props.model && provider?.models[props.model.id]

    return model?.thoughts === "summary"
      ? i18n.t("ui.message.thoughtSummary", { maker: provider?.name ?? model.name })
      : undefined
  }

  return (
    <Show when={!props.streaming}>
      <div data-slot="thought-footer">
        <Show when={note()}>{(value) => <span data-slot="thought-note">{value()}</span>}</Show>
        <Show when={text()}>
          <button type="button" data-slot="thought-copy" onClick={() => copy.copy(text())}>
            {i18n.t(copy.copied() ? "ui.message.copied" : "ui.message.copyThought")}
          </button>
        </Show>
      </div>
    </Show>
  )
}
