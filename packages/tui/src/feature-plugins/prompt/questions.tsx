import { isQuestionChangedError, type QuestionListRow } from "@openrho/client/promise"
import { Plugin } from "@openrho/plugin/tui"
import { questionLines } from "@openrho/util/question-lines"
import { useTerminalDimensions } from "@opentui/solid"
import { createMemo, createSignal, onCleanup, Show } from "solid-js"
import { createStore, reconcile, unwrap } from "solid-js/store"
import { DialogPrompt } from "../../ui/dialog-prompt"
import { DialogSelect, type DialogSelectOption } from "../../ui/dialog-select"
import { errorMessage } from "../../util/error"
import { truncateWidth } from "../../util/locale"

type Row = QuestionListRow

/** A question of up to this many letters stands as the card's heading; it takes two rows at most. */
const HEADING = 120
const isLong = (row: Row) => row.words.length > HEADING || row.words.includes("\n")

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many.replace("#", String(count)))
const oneLine = (words: string) => words.replace(/\s+/g, " ")
const chatOf = (row: Row) => row.title || "A chat without a name"
const answerOf = (row: Row) => row.answer?.join(", ")

const isChoice = (row: Row, words: string) => !!row.choices?.some((choice) => choice.label === words)
/** The two parts of an answer with several, to change it: what was ticked, and the person's own words. */
const ticksOf = (row: Row) => (row.multiple ? (row.answer ?? []).filter((words) => isChoice(row, words)) : [])
const wordsOf = (row: Row) =>
  row.multiple ? (row.answer ?? []).filter((words) => !isChoice(row, words)).join("\n") : ""

/** The other questions of the same card that nobody answered yet: their chat goes on after the last one. */
const others = (row: Row, rows: readonly Row[]) =>
  row.group === undefined
    ? []
    : rows.filter(
        (item) =>
          item.id !== row.id && item.state === "open" && item.group === row.group && item.sessionID === row.sessionID,
      )

const goesOn = (count: number) =>
  plural(count, "Its chat goes on when 1 more question is answered.", "Its chat goes on when # more are answered.")

/**
 * `/questions`: what the chats ask the person and what the person asks them, the same list as in the app. With words
 * behind it they are saved as the person's own, one line each.
 */
function setup(context: Plugin.Context) {
  const [state, setState] = createStore<{ rows: Row[] }>({ rows: [] })
  const api = context.client.question
  const read = () => api.list({ done: true }).then((rows) => setState("rows", reconcile(rows, { key: "id" })))
  // An engine from before this list does not know it: then there is no sign, and `/questions` says why.
  const quietly = () => void read().catch(() => undefined)

  const say = (message: string, variant: "info" | "success" | "warning" = "info") =>
    context.ui.toast.show({ message, variant })
  const failed = (error: unknown) => context.ui.toast.show({ message: errorMessage(error), variant: "error" })
  const waiting = () => state.rows.filter((row) => row.by === "chat" && row.state === "open")

  const chat = (sessionID: string) => {
    context.ui.dialog.clear()
    context.ui.router.navigate({ type: "session", sessionID })
  }

  const list = () => {
    context.ui.dialog.show(() => <Questions rows={state.rows} open={one} write={write} />)
    context.ui.dialog.set({ size: "large" })
  }

  const save = async (text: string) => {
    const questions = questionLines(text)
    if (questions.length === 0) return say("Write a question behind it, or /questions add for several.", "warning")
    const saved = await api.save({ questions })
    await read()
    say(
      `${plural(saved.length, "Saved 1 question.", "Saved # questions.")} Tell any chat to go through your questions.`,
      "success",
    )
  }

  const write = () => {
    const [busy, setBusy] = createSignal(false)
    context.ui.dialog.show(() => (
      <DialogPrompt
        title="Your questions"
        subtitle="One line is one question. Shift+Enter starts the next line."
        placeholder="What do you want to know? One line is one question."
        lines={8}
        size="large"
        busy={busy()}
        busyText="Saving…"
        onCancel={list}
        onConfirm={(text) => {
          setBusy(true)
          void save(text)
            .then(list, failed)
            .finally(() => setBusy(false))
        }}
      />
    ))
  }

  /** `own`: the words among them that the person wrote. They are kept when the answer does not go. */
  const answer = async (row: Row, words: readonly string[], own = "") => {
    try {
      const saved = await api.answer({ questionID: row.id, revision: row.revision, answer: words })
      await read()
      const left = others(saved, state.rows)
      // The rest of the same card comes first, so its chat goes on soonest.
      const next = left[0]
      if (next) {
        say(`Saved. ${goesOn(left.length)}`)
        return one(next)
      }
      say(
        saved.state === "done" ? "Your answer is in its chat." : "Saved. It goes to its chat as soon as it can.",
        "success",
      )
      if (waiting().length === 0) return context.ui.dialog.clear()
      list()
    } catch (error) {
      if (!isQuestionChangedError(error)) return failed(error)
      await read()
      say("This question changed while you looked at it. Read it again, then answer.", "warning")
      const now = state.rows.find((item) => item.id === row.id)
      if (!now) return
      one(now, now.multiple ? words.filter((label) => isChoice(now, label)) : [], own)
    }
  }

  const remove = async (row: Row) => {
    await api.remove({ questionID: row.id })
    await read()
    list()
  }

  const ownWords = (row: Row, chosen: readonly string[], own: string) => {
    const [busy, setBusy] = createSignal(false)
    context.ui.dialog.show(() => (
      <DialogPrompt
        // It was read on the card just before; whole, a long one pushes the box off a small screen.
        title={isLong(row) ? truncateWidth(row.words.trim().split("\n")[0]!, 60) : oneLine(row.words)}
        placeholder="Your answer"
        value={own}
        lines={4}
        size="large"
        busy={busy()}
        busyText="Sending…"
        onCancel={() => one(row, chosen, own)}
        onConfirm={(text) => {
          const words = text.trim()
          // Emptied: they are taken out of the answer.
          if (!words) return own ? one(row, chosen, "") : undefined
          setBusy(true)
          void answer(row, [...chosen, words], words).finally(() => setBusy(false))
        }}
      />
    ))
  }

  /** One question, with a harmless entry first: only Tab walks to an answer, and only Enter gives it. */
  const one = (now: Row, ticked: readonly string[] = ticksOf(now), own = wordsOf(now)) => {
    // As it is at this moment: it must not turn into another question between the reading and the Enter.
    const row = structuredClone(unwrap(now))
    const [chosen, setChosen] = createSignal(ticked)
    let away = false
    /** A second Enter while the first is on its way does nothing. */
    const once = (call: () => Promise<unknown>) => {
      if (away) return
      away = true
      void call()
        .catch(failed)
        .finally(() => (away = false))
    }
    const give = (words: readonly string[]) => once(() => answer(row, words, own))
    const back = { value: "back", title: row.state === "open" ? "Leave it open" : "Back", onSelect: list }
    const off = {
      value: "off",
      title: row.by === "chat" && row.state !== "done" ? "Go on without an answer" : "Take it off the list",
      onSelect: () => once(() => remove(row)),
    }
    const where = row.by === "chat" ? row.sessionID : row.answeredBy?.sessionID
    const door = where ? [{ value: "chat", title: "Open the chat", onSelect: () => chat(where) }] : []
    const options = () => {
      if (row.by === "person")
        return [
          back,
          ...(row.state === "done"
            ? [{ value: "again", title: "Ask again", onSelect: () => once(() => save(row.words).then(list)) }]
            : []),
          ...door,
          off,
        ]
      if (!row.here) return [back, ...door]
      return [
        back,
        ...(row.choices ?? []).map((choice, index) => ({
          value: `choice-${index}`,
          title: row.multiple ? `${chosen().includes(choice.label) ? "[x]" : "[ ]"} ${choice.label}` : choice.label,
          description: choice.detail,
          footer: row.advice === choice.label ? "recommended" : undefined,
          onSelect: () => {
            if (!row.multiple) return give([choice.label])
            setChosen((labels) =>
              labels.includes(choice.label)
                ? labels.filter((label) => label !== choice.label)
                : [...labels, choice.label],
            )
          },
        })),
        ...(row.multiple && (chosen().length > 0 || own)
          ? [
              {
                value: "send",
                title:
                  chosen().length === 0
                    ? "Send your words"
                    : plural(chosen().length, "Send the 1 chosen", "Send the # chosen") +
                      (own ? " and your words" : ""),
                onSelect: () => give(own ? [...chosen(), own] : chosen()),
              },
            ]
          : []),
        ...(row.ownWords
          ? [
              {
                value: "own",
                title: "In my own words",
                description: own ? oneLine(own) : undefined,
                onSelect: () => ownWords(row, chosen(), own),
              },
            ]
          : []),
        ...door,
        off,
      ]
    }
    const left = others(row, state.rows).length
    const long = isLong(row)
    context.ui.dialog.show(() => (
      <DialogSelect<string>
        title={row.by === "chat" ? chatOf(row) : "Your question"}
        asks
        footerHints={[{ title: "next", label: "tab" }]}
        renderFilter={false}
        flat={true}
        facts={{
          // Only the lines scroll: a long question must not push its answers off a small screen.
          title: long ? "The question" : oneLine(row.words),
          lines: [
            ...(long ? [...row.words.split("\n"), ""] : []),
            ...(row.why ? [row.why] : []),
            ...(answerOf(row) ? [`${row.by === "chat" ? "Your answer" : "Answer"}: ${answerOf(row)}`] : []),
            ...(row.here ? [] : ["This one is answered in its chat."]),
            ...(row.by === "chat" && row.here && row.state === "done"
              ? ["The chat has this already. A new answer goes there as a message."]
              : []),
            ...(row.here && left > 0 ? [goesOn(left)] : []),
          ],
        }}
        preserveSelection={true}
        options={options()}
      />
    ))
    context.ui.dialog.set({ size: "large" })
  }

  context.ui.slot({
    append: "app",
    render() {
      quietly()
      onCleanup(context.data.on("question.updated", quietly))
      onCleanup(context.data.on("server.connected", quietly))
      context.keymap.layer(() => ({
        mode: "global",
        commands: [
          {
            id: "questions.list",
            title: "Questions",
            description: "What your chats ask you and what you ask them; words behind it are saved as yours",
            group: "Session",
            palette: true,
            slash: { name: "questions", arguments: true },
            run: async (input?: string) => {
              const words = input?.trim() ?? ""
              if (words === "add") return write()
              if (words) return save(words).catch(failed)
              await read().then(list, failed)
            },
          },
        ],
      }))
      return null
    },
  })

  context.ui.slot({
    append: "prompt.footer",
    render: () => <Sign context={context} count={waiting().length} open={list} />,
  })
}

/** The list itself: what waits first, then the person's own, then what is done with its answer. */
function Questions(props: { rows: readonly Row[]; open: (row: Row) => void; write: () => void }) {
  const option = (row: Row, category: string, more: Partial<DialogSelectOption<string>> = {}) => ({
    value: row.id,
    title: oneLine(row.words),
    category,
    onSelect: () => props.open(row),
    ...more,
  })
  const options = createMemo((): DialogSelectOption<string>[] => {
    const asked = props.rows.filter((row) => row.by === "chat" && row.state !== "done")
    const own = props.rows.filter((row) => row.by === "person" && row.state !== "done")
    return [
      ...asked.map((row) =>
        option(row, "Waiting for you", {
          footer: row.state === "saved" ? "saved" : row.here ? chatOf(row) : "in its chat",
        }),
      ),
      ...own.map((row) => option(row, "Your questions", { footer: "no answer yet" })),
      { value: "add", title: "Write your own questions", category: "Your questions", onSelect: props.write },
      ...props.rows
        .filter((row) => row.state === "done")
        .map((row) => option(row, "Done", { description: oneLine(answerOf(row) ?? "settled in its chat") })),
    ]
  })

  return (
    <DialogSelect<string>
      title="Questions"
      placeholder="Search questions"
      // What waits stays above an answered one with the same words: Enter must not change an old answer.
      keepGroupOrder={true}
      preserveSelection={true}
      options={options()}
    />
  )
}

/** Under the box while questions wait, whichever chat asks them. */
function Sign(props: { context: Plugin.Context; count: number; open: () => void }) {
  const dimensions = useTerminalDimensions()
  return (
    <Show when={props.count > 0}>
      <text fg={props.context.theme.text.base} wrapMode="none" flexShrink={0} onMouseUp={props.open}>
        {dimensions().width < 80 ? `? ${props.count}` : plural(props.count, "? 1 question waits", "? # questions wait")}
      </text>
    </Show>
  )
}

export default Plugin.define({ id: "openrho.questions", setup })
