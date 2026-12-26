import { isQuestionChangedError, isQuestionNotFoundError } from "@openrho/client/promise"
import { questionLines } from "@openrho/util/question-lines"
import { Key } from "@solid-primitives/keyed"
import {
  createEffect,
  createMemo,
  createSignal,
  createUniqueId,
  For,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { OwnWords } from "../for-you/box"
import { useMachineName } from "../frame"
import { Button, Failed, Glyph, Lead, Line, List, Loading, Menu, Page, Section, Tag } from "../kit"
import { ago } from "../panel-model"
import { useOpenChat } from "../places/running"
import { useT } from "../use-t"
import { nextAfter, othersOpen, standsOpen } from "./model"
import { useQuestionSource, type QuestionEntry } from "./source"
import "../for-you/for-you.css"
import "./questions.css"

/** The done ones shown before "Show all". */
const DONE = 20

/**
 * Every question that waits for the person, whichever chat asks it, and the person's own to the agents. One stands open
 * at a time; an answer opens the next one.
 */
export function QuestionsPlace(props: { close: () => void }) {
  const t = useT()
  const source = useQuestionSource()
  const [state, setState] = createStore<{ pressed?: string; follow: boolean; all: boolean; unsent: Unsent[] }>({
    follow: false,
    all: false,
    unsent: [],
  })
  const keep = (one: Unsent) => setState("unsent", (before) => [...before, one])
  const [now, setNow] = createSignal(Date.now())
  const clock = setInterval(() => setNow(Date.now()), 30_000)

  onMount(() => source.setShown(true))
  onCleanup(() => {
    clearInterval(clock)
    source.setShown(false)
  })

  const waiting = () => source.entries().waiting
  const done = () => source.entries().done
  const open = createMemo<string | undefined>((before) => standsOpen(waiting(), state.pressed, before))

  return (
    <Page wide>
      <Lead>{t("openrho.questions.lead")}</Lead>
      <Show
        when={!source.failed()}
        fallback={<Failed text={t("openrho.questions.failed")} onRetry={() => void source.refresh()} />}
      >
        <Show when={!source.loading()} fallback={<Loading />}>
          <Section label={t("openrho.questions.waiting")}>
            <For each={state.unsent}>
              {(one, index) => (
                <div class="rb-card openrho-question-unsent" role="status">
                  <p>{t("openrho.questions.unsent", { question: one.question })}</p>
                  <p class="openrho-question-answer">{one.words}</p>
                  <Button
                    small
                    onClick={() => setState("unsent", (before) => before.filter((_, at) => at !== index()))}
                  >
                    {t("openrho.questions.unsent.close")}
                  </Button>
                </div>
              )}
            </For>
            <List label={t("openrho.questions.waiting")}>
              <Key each={waiting()} by="key" fallback={<Line title={t("openrho.questions.nothing")} />}>
                {(entry) => (
                  <Waiting
                    entry={entry()}
                    others={othersOpen(entry(), waiting())}
                    open={open() === entry().key}
                    focus={state.follow && open() === entry().key}
                    now={now()}
                    close={props.close}
                    onOpen={() => setState({ pressed: entry().key, follow: true })}
                    onAnswered={() => setState({ pressed: nextAfter(entry(), waiting()), follow: true })}
                    onUnsent={keep}
                  />
                )}
              </Key>
            </List>
          </Section>
          <Section label={t("openrho.questions.own")}>
            <Write />
            <Show when={source.entries().own.length}>
              <List label={t("openrho.questions.own")}>
                <Key each={source.entries().own} by="key">
                  {(entry) => <Own entry={entry()} now={now()} />}
                </Key>
              </List>
            </Show>
          </Section>
          <Show when={done().length}>
            <Section label={t("openrho.questions.done")}>
              <List label={t("openrho.questions.done")}>
                <Key each={state.all ? done() : done().slice(0, DONE)} by="key">
                  {(entry) => <Done entry={entry()} now={now()} close={props.close} onUnsent={keep} />}
                </Key>
              </List>
              <Show when={!state.all && done().length > DONE}>
                <div class="or-row">
                  <Button small onClick={() => setState("all", true)}>
                    {t("openrho.questions.done.all", { count: done().length })}
                  </Button>
                </div>
              </Show>
            </Section>
          </Show>
        </Show>
      </Show>
    </Page>
  )
}

/** Words that were written when their question went away: answered on another device, or taken off the list there. */
type Unsent = { readonly question: string; readonly words: string }

/** Where a question comes from and when: the chat, its computer when there are several, and how long ago. */
function useAbout() {
  const language = useLanguage()
  const t = useT()
  const machine = useMachineName()
  const source = useQuestionSource()

  return (entry: QuestionEntry, now: number, at = entry.row.time.asked) =>
    [
      entry.row.by === "chat" ? entry.row.title || t("openrho.untitled") : undefined,
      source.computers() > 1 ? machine(entry.conn) : undefined,
      ago(at, now, language.intl()),
    ]
      .filter(Boolean)
      .join(" · ")
}

/** Takes a question off its list, and says what went wrong when it did not go. */
function useRemove(entry: () => QuestionEntry) {
  const language = useLanguage()
  const t = useT()
  const source = useQuestionSource()
  const [problem, setProblem] = createSignal<string>()

  const remove = async () => {
    setProblem(undefined)

    try {
      await entry().ctx.sdk.api.question.remove({ questionID: entry().row.id })
    } catch (error) {
      if (!isQuestionNotFoundError(error))
        setProblem(t("openrho.questions.remove.failed", { reason: formatServerError(error, language.t) }))
    }
    await source.refresh()
  }

  return { remove, problem }
}

function Waiting(props: {
  entry: QuestionEntry
  others: number
  open: boolean
  focus: boolean
  now: number
  close: () => void
  onOpen: () => void
  onAnswered: () => void
  onUnsent: (one: Unsent) => void
}) {
  const t = useT()
  const about = useAbout()
  const openChat = useOpenChat(props.close)
  const row = () => props.entry.row
  // One that stood open once stays there unseen: what was written in it is still there when it opens again.
  const seen = createMemo<boolean>((before) => before || props.open, false)

  const saved = () =>
    [
      t("openrho.questions.saved", { answer: row().answer?.join(", ") ?? "" }),
      props.others ? t.count("openrho.questions.withOthers", props.others) : t("openrho.questions.saved.soon"),
    ].join(" · ")

  return (
    <>
      <Show when={!props.open}>
        <Line
          icon={<Glyph name={row().here ? "chat" : "lock"} />}
          title={row().words}
          detail={row().state === "saved" ? saved() : about(props.entry, props.now)}
          under={
            <Show when={!row().here}>
              <small>{t("openrho.questions.inItsChat")}</small>
            </Show>
          }
          onOpen={row().here ? props.onOpen : undefined}
          end={
            <Show when={!row().here && row().sessionID}>
              {(chat) => (
                <Button small onClick={() => openChat(props.entry.server, chat())}>
                  {t("openrho.questions.openChat")}
                </Button>
              )}
            </Show>
          }
        />
      </Show>
      <Show when={seen()}>
        <div hidden={!props.open}>
          <Card {...props} />
        </div>
      </Show>
    </>
  )
}

/** One question with its answers to press, and the box for the person's own words. */
function Card(props: {
  entry: QuestionEntry
  others: number
  focus: boolean
  /** Left out: it stands open. */
  open?: boolean
  now: number
  close: () => void
  onAnswered: () => void
  onUnsent: (one: Unsent) => void
  /** Only for one that has its answer already: it stays as it is. */
  onBack?: () => void
}) {
  const t = useT()
  const language = useLanguage()
  const about = useAbout()
  const source = useQuestionSource()
  const openChat = useOpenChat(props.close)
  const removal = useRemove(() => props.entry)
  const titleID = createUniqueId()
  const row = () => props.entry.row
  const choices = () => row().choices ?? []
  let article: HTMLElement | undefined

  const [state, setState] = createStore<{ busy: boolean; problem?: string; chosen: string[]; round: number }>({
    busy: false,
    round: 1,
    chosen: (row().answer ?? []).filter((words) => choices().some((choice) => choice.label === words)),
  })

  createEffect(() => {
    if (props.focus) article?.focus()
  })

  /** The person's own part of an answer with several: it stands in the box again, as its choices stand ticked. */
  const ownPart = () =>
    row().multiple
      ? (row().answer ?? []).filter((words) => !choices().some((choice) => choice.label === words)).join("\n")
      : ""

  const question = untrack(() => row().words)
  const [typed, setTyped] = createSignal("")
  // Sent, or let go on purpose: nothing is lost when the card goes away.
  let settled = true
  let gone = false

  const unsent = () => {
    if (!settled && typed()) props.onUnsent({ question, words: typed() })
  }

  onCleanup(() => {
    gone = true

    // While it is on its way, `send` knows first how that ended.
    if (!state.busy) unsent()
  })

  const send = async (answer: string[]) => {
    if (state.busy) return
    setState({ busy: true, problem: undefined })

    try {
      await props.entry.ctx.sdk.api.question.answer({
        questionID: row().id,
        revision: row().revision,
        answer,
      })
      settled = true
      props.onAnswered()
    } catch (error) {
      setState("problem", problemOf(error))

      if (gone) unsent()
    }
    await source.refresh()
    // What went out does not stay in the box: it would go along with the next answer.
    setState({ busy: false, round: settled ? state.round + 1 : state.round })
  }

  const problemOf = (error: unknown) => {
    if (isQuestionChangedError(error)) return t("openrho.questions.changed")

    if (isQuestionNotFoundError(error)) return t("openrho.questions.gone")

    return t("openrho.questions.answer.failed", { reason: formatServerError(error, language.t) })
  }

  const press = (label: string) => {
    // Words beside it go with it.
    if (!row().multiple) return void send([typed() ? `${label}\n${typed()}` : label])
    setState("chosen", (chosen) =>
      chosen.includes(label) ? chosen.filter((item) => item !== label) : [...chosen, label],
    )
  }

  /** In the order they stand on the card, not in the order they were pressed. */
  const chosen = () => choices().flatMap((choice) => (state.chosen.includes(choice.label) ? [choice.label] : []))

  return (
    <article ref={article} tabindex="-1" class="openrho-question" aria-labelledby={titleID}>
      <header class="openrho-for-you-head">
        <Show when={row().sessionID}>
          {(chat) => (
            <button type="button" class="openrho-for-you-chat" onClick={() => openChat(props.entry.server, chat())}>
              <Glyph name="chat" small />
              <span>{about(props.entry, props.now)}</span>
            </button>
          )}
        </Show>
      </header>
      <h2 id={titleID}>{row().words}</h2>
      <Show when={row().why}>{(why) => <p class="openrho-for-you-text">{why()}</p>}</Show>
      <Show when={row().answer?.length}>
        <p class="openrho-for-you-text">
          {t("openrho.questions.yours", { answer: row().answer?.join(", ") ?? "" })}
          <Show when={row().state === "done"}>
            <br />
            {t("openrho.questions.sentAlready")}
          </Show>
        </p>
      </Show>
      <Show when={choices().length}>
        <div class="openrho-for-you-choices" role="group" aria-label={t("openrho.forYou.choices")}>
          <For each={choices()}>
            {(choice) => {
              const picked = () =>
                row().multiple ? state.chosen.includes(choice.label) : row().advice === choice.label

              return (
                <button
                  type="button"
                  class="rb-card openrho-for-you-choice"
                  classList={{ "rb-picked": picked() }}
                  aria-pressed={row().multiple ? picked() : undefined}
                  disabled={state.busy}
                  onClick={() => press(choice.label)}
                >
                  <span class="openrho-for-you-choice-top">
                    <b>{choice.label}</b>
                    <Show when={row().advice === choice.label}>
                      <Tag tone="violet">{t("openrho.forYou.recommended")}</Tag>
                    </Show>
                  </span>
                  <Show when={choice.detail}>{(detail) => <small>{detail()}</small>}</Show>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
      <Show when={row().ownWords && state.round} keyed>
        <OwnWords
          start={untrack(ownPart)}
          placeholder={t("openrho.forYou.own")}
          busy={state.busy}
          aside={props.open === false}
          onWords={(words) => {
            settled = words === ownPart()
            setTyped(words)
          }}
          onSend={(words) => void send(row().multiple ? [...chosen(), words] : [words])}
        />
      </Show>
      <Show when={props.others}>
        <p class="openrho-for-you-text">{t.count("openrho.questions.withOthers", props.others)}</p>
      </Show>
      <div class="openrho-for-you-actions">
        <Button
          kind="plain"
          disabled={state.busy}
          onClick={() => {
            settled = true

            if (props.onBack) return props.onBack()
            void removal.remove().then(() => {
              if (removal.problem()) settled = false
            })
          }}
        >
          {t(props.onBack ? "openrho.questions.keep" : "openrho.questions.dismiss")}
        </Button>
        <Show when={row().multiple}>
          <Button
            kind="primary"
            busy={state.busy}
            disabled={!chosen().length && !typed()}
            onClick={() => void send(typed() ? [...chosen(), typed()] : chosen())}
          >
            {t("openrho.questions.save")}
          </Button>
        </Show>
      </div>
      <Show when={state.problem ?? removal.problem()}>
        {(problem) => (
          <p class="openrho-for-you-problem" role="alert">
            {problem()}
          </p>
        )}
      </Show>
    </article>
  )
}

/** The box for the person's own questions, many at once. */
function Write() {
  const t = useT()
  const language = useLanguage()
  const source = useQuestionSource()
  const [state, setState] = createStore<{ busy: boolean; problem?: string; round: number }>({ busy: false, round: 1 })
  let box: HTMLDivElement | undefined

  const save = async (text: string) => {
    const here = source.here()
    const questions = questionLines(text)

    if (!here || !questions.length || state.busy) return
    setState({ busy: true, problem: undefined })

    try {
      await here.ctx.sdk.api.question.save({ questions })
      await source.refresh()
      // An empty box for the next ones, with the caret in it.
      setState("round", (round) => round + 1)
      box?.querySelector<HTMLElement>('[contenteditable="true"], textarea')?.focus()
    } catch (error) {
      setState("problem", t("openrho.questions.own.failed", { reason: formatServerError(error, language.t) }))
    }
    setState("busy", false)
  }

  return (
    <div ref={box} class="openrho-question-write">
      <Show when={state.round} keyed>
        <OwnWords placeholder={t("openrho.questions.own.box")} busy={state.busy} onSend={(words) => void save(words)} />
      </Show>
      <p class="openrho-for-you-text">{t("openrho.questions.own.hint")}</p>
      <Show when={state.problem}>
        {(problem) => (
          <p class="openrho-for-you-problem" role="alert">
            {problem()}
          </p>
        )}
      </Show>
    </div>
  )
}

function Own(props: { entry: QuestionEntry; now: number }) {
  const t = useT()
  const about = useAbout()
  const removal = useRemove(() => props.entry)

  return (
    <Line
      icon={<span class="or-job-dot" data-status="waiting" />}
      title={props.entry.row.words}
      detail={removal.problem() ?? [t("openrho.questions.own.open"), about(props.entry, props.now)].join(" · ")}
      bad={!!removal.problem()}
      end={
        <Menu
          label={t("openrho.questions.more", { question: props.entry.row.words })}
          items={[{ label: t("openrho.questions.remove"), run: () => void removal.remove() }]}
        />
      }
    />
  )
}

/** A question that is done, with its answer beside it. */
function Done(props: { entry: QuestionEntry; now: number; close: () => void; onUnsent: (one: Unsent) => void }) {
  const t = useT()
  const language = useLanguage()
  const about = useAbout()
  const source = useQuestionSource()
  const openChat = useOpenChat(props.close)
  const removal = useRemove(() => props.entry)
  const [state, setState] = createStore<{ changing: boolean; problem?: string }>({ changing: false })
  const row = () => props.entry.row
  const own = () => row().by === "person"
  const chat = () => (own() ? row().answeredBy?.sessionID : row().sessionID)
  const problem = () => state.problem ?? removal.problem()

  const again = async () => {
    setState("problem", undefined)

    try {
      await props.entry.ctx.sdk.api.question.save({ questions: [row().words] })
      await source.refresh()
    } catch (error) {
      setState("problem", t("openrho.questions.own.failed", { reason: formatServerError(error, language.t) }))
    }
  }

  const items = () => [
    ...(!own() && row().here ? [{ label: t("openrho.questions.change"), run: () => setState("changing", true) }] : []),
    ...(own() ? [{ label: t("openrho.questions.again"), run: () => void again() }] : []),
    ...(chat() ? [{ label: t("openrho.questions.openChat"), run: () => openChat(props.entry.server, chat()!) }] : []),
    { label: t("openrho.questions.remove"), run: () => void removal.remove() },
  ]

  return (
    <Show
      when={!state.changing}
      fallback={
        <Card
          entry={props.entry}
          others={0}
          focus
          now={props.now}
          close={props.close}
          onAnswered={() => setState("changing", false)}
          onUnsent={props.onUnsent}
          onBack={() => setState("changing", false)}
        />
      }
    >
      <Line
        icon={<Glyph name="check" />}
        title={row().words}
        detail={
          problem() ??
          [own() ? row().answeredBy?.title : undefined, about(props.entry, props.now, row().time.answered)]
            .filter(Boolean)
            .join(" · ")
        }
        bad={!!problem()}
        under={<p class="openrho-question-answer">{row().answer?.join(", ") || t("openrho.questions.settled")}</p>}
        end={<Menu label={t("openrho.questions.more", { question: row().words })} items={items()} />}
      />
    </Show>
  )
}
