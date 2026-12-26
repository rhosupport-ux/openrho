import { createEffect, createMemo, createSignal, Show, type ParentProps } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { ForYou } from "@openrho/schema/for-you"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { clockTime, useNow } from "./guard/state"
import { chatOf } from "./for-you/model"
import { inboxState } from "./model"
import { useOptionalJobSource } from "@/jobs/source"
import { useOptionalAutomationSource } from "@/automations/source"
import { chatSign } from "./pushed"
import { chatWhy, unused, whyShort, whyWords, type Why } from "./why"
import { StateSymbol } from "./state-symbol"
import { StepSign } from "./step-sign"
import { ToolMark } from "./tool-mark"
import { workingNow } from "./working-now"
import { ToolSentence } from "./working-words"

type Entry = Pick<InboxEntry, "status" | "ctx" | "server" | "session" | "since">

/** A chat's state as shown: its machine's connection comes before what it was doing when that broke. */
export const shownState = (entry: Entry) => {
  const state = inboxState(entry.status)

  return state === "working" && entry.ctx.sdk.connection.status() === "reconnecting" ? "lost" : state
}

/** A chat that ended this long ago is read from what the list said, not by loading its messages. */
const READ_WITHIN_MS = 24 * 60 * 60_000

/**
 * A chat's state: its hand-drawn symbol and the words, with why it is quiet (line 112). `waited` adds how long it has
 * been waiting for the person.
 */
export function OpenRhoChatState(props: { entry: Entry; waited?: boolean }) {
  const language = useLanguage()
  const jobs = useOptionalJobSource()
  const automations = useOptionalAutomationSource()
  const state = () => shownState(props.entry)
  const data = () => props.entry.ctx.data.session
  const messages = () => data().message.list(props.entry.session.id)

  // The last words and the error are in the messages; a row that ended lately reads them once.
  let read = ""
  createEffect(() => {
    const session = props.entry.session
    const ended = session.time.idle
    if (!session.outcome || ended === undefined || Date.now() - ended > READ_WITHIN_MS) return
    const mark = `${session.id} ${ended}`
    if (read === mark || messages().length > 0) return
    read = mark
    void data()
      .message.sync(session.id)
      .catch(() => undefined)
  })

  const known = () => {
    const id = props.entry.session.id
    const times = automations
      ?.entries()
      .flatMap(({ server, row }) =>
        server === props.entry.server &&
        row.status === "active" &&
        row.nextDueAt !== undefined &&
        row.action.type === "prompt" &&
        (row.action.to && "session" in row.action.to ? row.action.to.session : row.sessionID) === id
          ? [row.nextDueAt]
          : [],
      )
    return chatWhy({
      now: Date.now(),
      offline: state() === "lost",
      status: props.entry.status,
      messages: messages(),
      jobs:
        jobs
          ?.entries()
          .filter(
            (job) => job.server === props.entry.server && job.row.sessionID === id && job.row.status === "running",
          )
          .map((job) => job.row.kind) ?? [],
      card: ForYou.waits(chatOf(props.entry).metadata, id),
      outcome: props.entry.session.outcome,
      nextRun: times?.length ? Math.min(...times) : undefined,
      pull: chatSign(props.entry.ctx.sdk.scope, id)?.sign,
      listed: props.entry.session.state,
    })
  }

  // Stopped before its first answer, a chat gives the words back to the box and holds nothing. The list only says that it
  // once ran, so such a row looks once whether there is anything in it.
  const [empty, setEmpty] = createSignal(false)
  let looked: string | undefined
  createEffect(() => {
    const session = props.entry.session
    if (state() === "lost" || known().state !== "unknown" || session.outcome || messages().length > 0) return
    if (looked === session.id || unused(known(), session)) return
    looked = session.id
    setEmpty(false)
    void data()
      .message.sync(session.id)
      .then(() => looked === session.id && setEmpty(true))
      .catch(() => undefined)
  })

  const why = (): Why => {
    const now = known()

    if (state() === "lost" || now.state !== "unknown" || messages().length > 0) return now

    if (unused(now, props.entry.session)) return { state: "new" }

    return empty() ? { state: "broke-off", reason: "stopped" } : now
  }

  const words = (key: string, values?: Record<string, string>) =>
    language.t(key as Parameters<typeof language.t>[0], values)
  const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  // The row shows short words; the whole state is its accessible name, since a screen reader cannot see the symbol.
  const full = () => whyWords(why(), words, clock)
  const waiting = () => why().state === "needs-you" && !!props.waited
  const drawn = () => {
    const now = why().state

    return now === "new" ? "unknown" : now
  }

  return (
    <span
      class="rb-chat-state"
      title={full()}
      // A name here would replace the waiting time beside it, so while that shows, the words are read as they stand.
      aria-label={waiting() ? undefined : full()}
      data-state={why().state}
      data-why={why().reason}
    >
      <StateSymbol state={drawn()} />
      <span classList={{ "rb-shimmer": why().state === "works" }}>{whyShort(why(), words, clock)}</span>
      <Show when={waiting()}>
        <Waiting since={props.entry.since ?? Date.now()} />
      </Show>
    </span>
  )
}

/**
 * A chat's second line. While its agent is at it, what it does this moment, as a sign and a few words ("Searching the
 * web"); otherwise the row's own words, which are the children. What it does it to stays in the chat: a row has no room.
 */
export function ChatDoing(props: ParentProps<{ entry: Pick<Entry, "status" | "ctx" | "session"> }>) {
  const language = useLanguage()
  const data = () => props.entry.ctx.data.session

  // The list knows that a chat works; only its messages say at what. A row that works reads them once.
  let read: string | undefined
  createEffect(() => {
    const id = props.entry.session.id

    if (props.entry.status !== "working" || read === id || data().message.list(id).length > 0) return

    read = id
    void data()
      .message.sync(id)
      .catch(() => undefined)
  })

  const doing = createMemo(
    () => {
      if (props.entry.status !== "working") return undefined

      const step = data()
        .message.list(props.entry.session.id)
        .findLast((message) => message.type === "assistant")

      const now = step && workingNow({ connected: true, step })

      if (now?.type === "thinking") return { type: now.type }

      // What it does it to stays out, so the words are the ones for a step with no target.
      return now?.type === "tool"
        ? { type: now.type, words: { verb: now.verb, mark: now.mark, connector: now.connector } }
        : undefined
    },
    undefined,
    // The words of a thought grow many times a second; the line changes only when the step does.
    {
      equals: (before, after) =>
        before?.type === after?.type &&
        before?.words?.verb === after?.words?.verb &&
        before?.words?.mark === after?.words?.mark &&
        before?.words?.connector === after?.words?.connector,
    },
  )

  return (
    <Show when={doing()} fallback={props.children}>
      {(step) => (
        <span class="openrho-chat-doing">
          <StepSign step={step().words?.verb ?? "think"} running />
          <Show when={step().words?.mark}>{(mark) => <ToolMark mark={mark()} />}</Show>
          <span>
            <Show when={step().words} fallback={language.t("openrho.now.thinking")}>
              {(words) => <ToolSentence tense="now" words={words()} />}
            </Show>
          </span>
        </span>
      )}
    </Show>
  )
}

function Waiting(props: { since: number }) {
  const now = useNow()

  return <time class="rb-chat-wait">{clockTime(now() - props.since)}</time>
}
