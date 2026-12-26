import { createStore, unwrap } from "solid-js/store"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { usePaste, useRenderer, useTerminalDimensions } from "@opentui/solid"
import {
  decodePasteBytes,
  stripAnsiSequences,
  TextAttributes,
  type BoxRenderable,
  type ScrollBoxRenderable,
  type TextareaRenderable,
} from "@opentui/core"
import { openUrl } from "@openrho/util/open"
import { useTheme } from "../../context/theme"
import type { FormAnswer, FormField, FormValue } from "@openrho/client"
import { useData, type FormWithLocation } from "../../context/data"
import { useClipboard } from "../../context/clipboard"
import { SplitBorder } from "../../ui/border"
import { useDialog } from "../../ui/dialog"
import { useToast } from "../../ui/toast"
import { Keymap } from "../../context/keymap"
import { useInteractivity } from "../../context/interactivity"
import { useCursorStyle } from "../../config"
import { errorMessage } from "../../util/error"
import { createAnswerGuard, typedText } from "../../util/answer-guard"
import { typeIntoSessionPrompt } from "../../component/prompt/draft-stash"
import {
  formCustom,
  formDisplayValue,
  formInitialValues,
  formLabel,
  formRows,
  FORM_CHOOSE_FIRST,
  FORM_NOTHING,
  formHint,
  formReplacesPreset,
  formSuggested,
  formSetMultiselectCustom,
  formTextual,
  formToggleMultiselect,
  formValidateValue,
  formWalk,
  isFormAnswerField,
} from "../../util/form"
import type { FormAnswerField } from "../../util/form"

export const FORM_MODE = "form"

function truncate(label: string, max: number) {
  return label.length > max ? label.slice(0, max - 1).trimEnd() + "…" : label
}

type FormDraft = {
  tab: number
  answers: Record<string, FormValue | undefined>
  custom: Record<string, string | undefined>
  externalReady: Record<string, boolean>
  selected: number
  editing: boolean
  error: string
}

// Holds in-progress answers per form across FormPrompt remounts, since the
// session route is keyed by sessionID and unmounts on tab switch. Mirrors
// component/prompt/draft-stash.ts: a draft is consumed on take.
const drafts = new Map<string, FormDraft>()

export function FormPrompt(props: { form: FormWithLocation }) {
  const data = useData()
  const theme = useTheme()
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const dialog = useDialog()
  const keymap = Keymap.use()
  const enabled = useInteractivity()
  const active = () => enabled() && dialog.stack.length === 0 && keymap.mode.current() === FORM_MODE
  const cursorStyle = useCursorStyle()
  const clipboard = useClipboard()
  const toast = useToast()
  const initial = formInitialValues(props.form.fields)
  const draft = drafts.get(props.form.id)
  drafts.delete(props.form.id)

  const [tabHover, setTabHover] = createSignal<number | "confirm" | null>(null)
  const [reviewContentHeight, setReviewContentHeight] = createSignal(0)
  const [store, setStore] = createStore<FormDraft>(
    (draft && { ...draft, selected: draft.editing ? draft.selected : FORM_NOTHING }) ?? {
      tab: 0,
      answers: initial.answers,
      custom: initial.custom,
      externalReady: {},
      selected: FORM_NOTHING,
      editing: false,
      error: "",
    },
  )

  let textarea: TextareaRenderable | undefined
  const [inputTarget, setInputTarget] = createSignal<TextareaRenderable>()
  let review: ScrollBoxRenderable | undefined

  const message = createMemo(() => {
    const value = props.form.metadata?.["message"]
    return typeof value === "string" ? value : undefined
  })
  const fields = createMemo(() => {
    const answers: Record<string, FormValue | undefined> = {}
    return props.form.fields.filter((field) => {
      if (field.type === "external") return true
      const active = (field.when ?? []).every((when) => {
        const value = answers[when.key]
        if (value === undefined) return false
        const hit = Array.isArray(value) ? value.some((item) => item === when.value) : value === when.value
        return when.op === "eq" ? hit : !hit
      })
      if (active) answers[field.key] = store.answers[field.key]
      return active
    })
  })
  const single = createMemo(() => {
    const list = fields()
    if (list.length !== 1) return false
    const field = list[0]
    if (field.type === "external") return false
    return field.type === "boolean" || (field.type === "string" && field.options !== undefined)
  })
  const tabs = createMemo(() => (single() ? 1 : fields().length + 1))
  const tabbed = createMemo(() => {
    const width = fields().reduce((sum, item) => sum + truncate(formLabel(item), 24).length + 3, "Submit".length + 3)
    return width <= dimensions().width - 8
  })
  const completed = (item: FormField) => {
    const value = store.answers[item.key]
    if (value === undefined) return false
    if (item.type === "external") return value === true
    return formValidateValue(item, value) === undefined
  }
  const answered = createMemo(() => fields().filter(completed).length)
  const field = createMemo(() => fields()[store.tab])
  const answerField = createMemo(() => {
    const current = field()
    return current && isFormAnswerField(current) ? current : undefined
  })
  const externalField = createMemo(() => {
    const current = field()
    return current?.type === "external" ? current : undefined
  })
  const confirm = createMemo(() => !single() && store.tab >= fields().length)
  const reviewMaxHeight = createMemo(() => Math.max(3, dimensions().height - 14))
  const configuredRows = createMemo(() => {
    const current = answerField()
    return current ? formRows(current) : []
  })
  const rows = createMemo(() => {
    const current = answerField()
    if (!current) return []
    const configured = configuredRows()
    const value = store.answers[current.key]
    if (current.type !== "multiselect" || !Array.isArray(value)) return configured
    const known = new Set(configured.map((row) => row.value))
    return [
      ...configured,
      ...value
        .filter((item) => !known.has(item) && item !== store.custom[current.key])
        .map((item) => ({ value: item, label: item, description: undefined })),
    ]
  })
  const textual = createMemo(() => {
    if (confirm()) return false
    return formTextual(answerField())
  })
  const custom = createMemo(() => {
    return formCustom(answerField())
  })
  const multi = createMemo(() => answerField()?.type === "multiselect")
  const placeholder = createMemo(() => {
    const current = answerField()
    if (current?.type === "string") {
      if (current.placeholder) return current.placeholder
      if (current.format === "email") return "name@example.com"
      if (current.format === "uri") return "https://example.com"
      if (current.format === "date") return "YYYY-MM-DD"
      if (current.format === "date-time") return "YYYY-MM-DDTHH:MM:SSZ"
    }
    if (current?.type === "number" || current?.type === "integer") {
      const minimum = typeof current.minimum === "number" ? current.minimum : undefined
      const maximum = typeof current.maximum === "number" ? current.maximum : undefined
      if (minimum !== undefined && maximum !== undefined) return `${minimum}-${maximum}`
      if (minimum !== undefined) return `at least ${minimum}`
      if (maximum !== undefined) return `at most ${maximum}`
    }
    return "Type your answer"
  })
  const other = createMemo(() => custom() && store.selected === rows().length)
  // Every page without a text box: Tab goes to an answer, to the link or to Submit, and only Enter does it.
  const choosing = createMemo(() => !textual() && !store.editing)
  const input = createMemo(() => store.custom[answerField()?.key ?? ""] ?? "")
  const customPicked = createMemo(() => {
    const value = input()
    if (!value) return false
    const answer = store.answers[answerField()?.key ?? ""]
    if (Array.isArray(answer)) return answer.includes(value)
    return answer === value
  })
  const customChecked = createMemo(() => customPicked() || (multi() && other() && store.editing))
  const actionLabel = createMemo(() => {
    if (confirm()) return "Submit"
    const external = externalField()
    if (external) {
      if (store.answers[external.key] === true) return "Continue"
      return store.externalReady[external.key] ? "I finished" : "Open the link"
    }
    if (multi()) {
      if (other() && store.editing) return "done"
      if (other() && !input()) return "edit"
      return "toggle"
    }
    if (single()) return "submit"
    return "confirm"
  })

  onCleanup(() => {
    // A reply or cancel removes the form from data before this unmount runs, so a
    // form still listed here is only hidden by navigation and worth restoring.
    const pending = data.session.form
      .list(props.form.sessionID, props.form.location)
      ?.some((item) => item.id === props.form.id)
    if (!pending) return
    // Textual answers live in the editor until committed, so capture them here.
    const current = answerField()
    const snapshot = unwrap(store)
    drafts.set(props.form.id, {
      ...snapshot,
      custom:
        current && textarea && !textarea.isDestroyed
          ? { ...snapshot.custom, [current.key]: textarea.plainText }
          : snapshot.custom,
    })
  })

  // Refs publish after initialization so burst typing stays with the interceptor until the editor is ready.
  createEffect(() => {
    const target = inputTarget()
    if (!target || target.isDestroyed) return
    if (!active()) {
      target.blur()
      target.focusable = false
      return
    }
    target.focusable = true
    target.focus()
  })

  // A key that was meant for the message box never answers: see `createAnswerGuard`.
  const guard = createAnswerGuard()
  const ready = (run: () => void) => () => {
    if (guard.ready()) run()
  }

  onCleanup(
    keymap.intercept("key", ({ event, consume }) => {
      if (!active()) return guard.restart()
      guard.key(event)
      const current = answerField()
      // Words go into the question's own answer, where it has one, and only Enter there sends them.
      const typed = typedText(event)
      const writes = choosing() && !confirm() && custom() && !!typed?.trim()
      const copies = !!externalField() && event.name === "c" && store.selected !== FORM_NOTHING
      if (writes) setStore("selected", rows().length)
      // Copying the link is offered beside opening it, once Tab has gone there.
      else if (choosing() && guard.letsGo(event) && !copies) letGo()
      // Words at a question that takes none were meant for the message box, and wait there.
      if (choosing() && !custom() && typed !== undefined && !copies) typeIntoSessionPrompt(props.form.sessionID, typed)
      if (textual() && typed !== undefined) replacePreset(typed)
      if (textual() && event.name !== "tab" && event.name !== "return") touched.add(current!.key)
      if (textual() || !other() || (store.editing && renderer.currentFocusedEditor === textarea)) return
      if (event.ctrl || event.meta || event.option || event.super || event.hyper) return
      if ((!store.editing && event.sequence === " ") || !/^[^\p{C}\p{Zl}\p{Zp}]$/u.test(event.sequence)) return
      if (!current) return
      updateCustom(current, input() + event.sequence)
      if (!store.editing) setStore("editing", true)
      consume()
    }),
  )

  // Number fields the person has edited: from then on a digit is added, not put in place of the preset.
  const touched = new Set<string>()
  function replacePreset(typed: string) {
    const current = answerField()
    if (!current || touched.has(current.key) || !textarea || textarea.isDestroyed) return
    if (formReplacesPreset(current, textarea.plainText, typed)) textarea.setText("")
    touched.add(current.key)
  }

  function letGo() {
    setStore("selected", FORM_NOTHING)
  }

  function answer(key: string, value: FormValue | undefined) {
    const field = fields().find((item) => item.key === key)
    setStore(
      "answers",
      key,
      Array.isArray(value) && value.length === 0 && field?.type === "multiselect" && !field.required
        ? undefined
        : value,
    )
    setStore("error", "")
  }

  function reply(answer: FormAnswer) {
    void data.session.form
      .reply({ sessionID: props.form.sessionID, formID: props.form.id, answer }, props.form.location)
      .catch(showError)
  }

  function replySingle(field: FormAnswerField, value: FormValue) {
    reply({ [field.key]: value })
  }

  function pick(value: FormValue, customValue?: string) {
    const current = answerField()
    if (!current) return
    const invalid = formValidateValue(current, value)
    if (invalid) {
      setStore("error", invalid)
      return
    }
    answer(current.key, value)
    if (customValue !== undefined) setStore("custom", current.key, customValue)
    if (single()) {
      replySingle(current, value)
      return
    }
    selectTab(store.tab + 1)
  }

  function toggle(value: string) {
    const current = answerField()
    if (!current) return
    answer(current.key, formToggleMultiselect(store.answers[current.key], value))
  }

  function updateCustom(current: FormAnswerField, value: string) {
    const previous = store.custom[current.key]
    if (previous === value) return
    setStore("custom", current.key, value)
    answer(
      current.key,
      current.type === "multiselect"
        ? formSetMultiselectCustom(store.answers[current.key], previous, value)
        : value || undefined,
    )
  }

  function selectTab(index: number) {
    setStore("tab", index)
    letGo()
    setStore("editing", false)
    setStore("error", "")
  }

  function selectOption() {
    if (other()) {
      if (!multi()) {
        setStore("editing", true)
        return
      }
      const value = input()
      if (value && customPicked()) {
        toggle(value)
        return
      }
      setStore("editing", true)
      return
    }
    const row = rows()[store.selected]
    if (!row) return
    if (multi()) {
      toggle(String(row.value))
      return
    }
    pick(row.value)
  }

  function pasteCustom(value: string) {
    const current = answerField()
    if (!current || textual() || !custom() || confirm()) return false
    setStore("selected", rows().length)
    updateCustom(current, input() + value)
    setStore("editing", true)
    return true
  }

  usePaste((event) => {
    if (!active()) return
    const value = stripAnsiSequences(decodePasteBytes(event.bytes)).replace(/\r\n?/g, "\n")
    if (store.editing && renderer.currentFocusedEditor === textarea) {
      textarea.insertText(value)
      event.preventDefault()
      return
    }
    if (pasteCustom(value)) return event.preventDefault()
    if (textual()) return replacePreset(value)
    if (!choosing()) return
    guard.restart()
    letGo()
    typeIntoSessionPrompt(props.form.sessionID, value)
  })

  function pasteClipboard() {
    return clipboard
      .read()
      .then((content) => {
        if (!active() || content?.mime !== "text/plain") return
        const value = stripAnsiSequences(content.data).replace(/\r\n?/g, "\n")
        if (store.editing || textual()) {
          textarea?.insertText(value)
          return
        }
        pasteCustom(value)
      })
      .catch(toast.error)
  }

  function commitInput(text: string) {
    const current = answerField()
    if (!current) return false
    const isTextual = textual()
    const isMulti = multi()
    if (!text) {
      const value =
        !isTextual && isMulti
          ? formSetMultiselectCustom(store.answers[current.key], store.custom[current.key], "")
          : undefined
      if (isTextual || !isMulti) {
        const invalid = formValidateValue(current, value)
        if (invalid) {
          setStore("error", invalid)
          return false
        }
      }
      answer(current.key, value)
      setStore("custom", current.key, "")
      setStore("editing", false)
      return true
    }

    if (isTextual && (current.type === "number" || current.type === "integer")) {
      const value = Number(text)
      const invalid = formValidateValue(current, value)
      if (invalid) {
        setStore("error", invalid)
        return false
      }
      answer(current.key, value)
    }

    if (isTextual && current.type === "string") {
      const invalid = formValidateValue(current, text)
      if (invalid) {
        setStore("error", invalid)
        return false
      }
      answer(current.key, text)
    }

    if (!isTextual && isMulti) {
      answer(current.key, formSetMultiselectCustom(store.answers[current.key], store.custom[current.key], text))
    }

    if (!isTextual && !isMulti) {
      const invalid = formValidateValue(current, text)
      if (invalid) {
        setStore("error", invalid)
        return false
      }
      answer(current.key, text)
    }

    const configured = current.type === "string" && current.options?.some((option) => option.value === text)
    setStore("custom", current.key, configured ? "" : text)
    setStore("editing", false)
    return true
  }

  function submitInput(text: string, direction: 1 | -1 = 1) {
    if (!commitInput(text)) {
      if (direction === -1) selectTab((store.tab + direction + tabs()) % tabs())
      return
    }
    if (!single()) selectTab((store.tab + direction + tabs()) % tabs())
  }

  function selectTabFromMouse(target?: FormField) {
    const targetIndex = () => {
      const index = target ? fields().findIndex((field) => field === target) : fields().length
      return index === -1 ? fields().length : index
    }
    const move = () => selectTab(targetIndex())
    if (!textual() && !store.editing) {
      move()
      return
    }
    if (!commitInput(textarea?.plainText?.trim() ?? "")) {
      if (targetIndex() < store.tab) move()
      return
    }
    move()
  }

  function cancel() {
    void data.session.form
      .cancel({ sessionID: props.form.sessionID, formID: props.form.id }, props.form.location)
      .catch(showError)
  }

  function showError(error: unknown) {
    setStore("error", errorMessage(error))
  }

  function openExternal() {
    const current = externalField()
    if (!current) return
    setStore("error", "")
    letGo()
    void openUrl(current.url)
      .then(() => setStore("externalReady", { ...store.externalReady, [current.key]: true }))
      .catch(() => setStore("error", "Could not open the browser. Copy the URL and continue manually."))
  }

  function copyExternal() {
    const current = externalField()
    if (!current) return
    void clipboard
      .write(current.url)
      .then(() => {
        setStore("externalReady", { ...store.externalReady, [current.key]: true })
        toast.show({ message: "Copied URL to clipboard", variant: "info" })
      })
      .catch(toast.error)
  }

  function acknowledgeExternal() {
    const current = externalField()
    if (!current) return
    if (store.answers[current.key] === true) {
      selectTab(store.tab + 1)
      return
    }
    if (!store.externalReady[current.key]) {
      openExternal()
      return
    }
    answer(current.key, true)
    selectTab(store.tab + 1)
  }

  function submit() {
    const unacknowledged = fields().find((field) => field.type === "external" && store.answers[field.key] !== true)
    if (unacknowledged) {
      setStore("error", `External action must be acknowledged: ${formLabel(unacknowledged)}`)
      return
    }
    const invalid = fields()
      .filter(isFormAnswerField)
      .find((field) => formValidateValue(field, store.answers[field.key]))
    if (invalid) {
      setStore("error", `${formLabel(invalid)}: ${formValidateValue(invalid, store.answers[invalid.key])}`)
      return
    }
    reply(
      Object.fromEntries(
        fields().flatMap((field) => {
          const value = store.answers[field.key]
          return value === undefined ? [] : [[field.key, value] as const]
        }),
      ),
    )
  }

  onMount(() => onCleanup(keymap.mode.push(FORM_MODE, () => dialog.stack.length === 0)))

  Keymap.createLayer(() => ({
    mode: FORM_MODE,
    enabled: !confirm() && answerField() !== undefined,
    commands: [
      {
        id: "prompt.paste",
        title: "Paste from clipboard",
        group: "Form",
        run: (_input, event) => {
          event?.preventDefault()
          event?.stopPropagation()
          return pasteClipboard()
        },
      },
    ],
  }))

  Keymap.createLayer(() => ({
    mode: FORM_MODE,
    priority: 1,
    enabled: (store.editing || textual()) && !confirm(),
    commands: [
      {
        id: "prompt.clear",
        title: "Clear answer edit",
        group: "Form",
        run() {
          const text = textarea?.plainText ?? ""
          if (!text) {
            if (textual()) {
              cancel()
              return
            }
            setStore("editing", false)
            return
          }
          textarea?.setText("")
        },
      },
      {
        bind: "escape",
        title: textual() ? "Dismiss form" : "Close answer edit",
        group: "Form",
        run: () => {
          if (textual()) {
            cancel()
            return
          }
          setStore("editing", false)
        },
      },
      {
        bind: "tab",
        title: "Next field",
        group: "Form",
        run: () => {
          const text = textarea?.plainText?.trim() ?? ""
          submitInput(text)
        },
      },
      {
        bind: "shift+tab",
        title: "Previous field",
        group: "Form",
        run: () => {
          const text = textarea?.plainText?.trim() ?? ""
          submitInput(text, -1)
        },
      },
      {
        bind: "up",
        title: "Leave answer edit",
        group: "Form",
        run: () => {
          if (textual() || !textarea || textarea.isDestroyed) return false
          if (textarea.scrollY + textarea.visualCursor.visualRow > 0) return false
          setStore("editing", false)
          letGo()
        },
      },
      {
        bind: "return",
        title: "Submit answer edit",
        group: "Form",
        run: () => {
          if (!guard.settled()) return
          const text = textarea?.plainText?.trim() ?? ""
          const current = answerField()
          if (!current) return
          if (textual()) {
            submitInput(text)
            return
          }
          const wasMulti = multi()
          if (!commitInput(text) || wasMulti || !text) return
          if (single()) {
            replySingle(current, text)
            return
          }
          selectTab(store.tab + 1)
        },
      },
    ],
  }))

  Keymap.createLayer(() => {
    const external = externalField()
    const total = external || confirm() ? 1 : rows().length + (custom() ? 1 : 0)
    // Only Tab chooses an answer, and goes on to the next field after the last one. Arrows let go.
    const walk = (delta: number) => {
      if (!guard.ready()) return
      const next = formWalk(store.selected, delta, total)
      if (next !== undefined) return setStore({ selected: next, error: "" })
      const tab = Math.max(0, Math.min(tabs() - 1, store.tab + delta))
      if (tab !== store.tab) selectTab(tab)
    }

    const chosen = (run: () => void) =>
      ready(() => {
        if (store.selected === FORM_NOTHING) return setStore("error", FORM_CHOOSE_FIRST)
        run()
      })

    return {
      mode: FORM_MODE,
      enabled: !store.editing && !textual(),
      commands: [
        {
          id: "app.exit",
          title: "Dismiss form",
          group: "Form",
          run: cancel,
        },
        { bind: "left,right", title: "Choose nothing", group: "Form", run: letGo },
        {
          bind: "tab",
          title: "Next answer",
          group: "Form",
          run: () => walk(1),
        },
        {
          bind: "shift+tab",
          title: "Previous answer",
          group: "Form",
          run: () => walk(-1),
        },
        ...(external
          ? [
              {
                bind: "return",
                title:
                  store.answers[external.key] === true
                    ? "Continue"
                    : store.externalReady[external.key]
                      ? "Confirm completion"
                      : "Open link",
                group: "Form",
                run: chosen(acknowledgeExternal),
              },
              { bind: "c", title: "Copy link", group: "Form", run: ready(() => {
                  if (store.selected !== FORM_NOTHING) copyExternal()
                }) },
              { bind: "escape", title: "Dismiss form", group: "Form", run: ready(cancel) },
            ]
          : confirm()
            ? [
                {
                  bind: "return",
                  title: "Submit form",
                  group: "Form",
                  run: chosen(submit),
                },
                {
                  bind: "escape",
                  title: "Dismiss form",
                  group: "Form",
                  run: ready(cancel),
                },
                { bind: "up", title: "Scroll review", group: "Form", run: () => review?.scrollBy(-1) },
                { bind: "down", title: "Scroll review", group: "Form", run: () => review?.scrollBy(1) },
              ]
            : [
                { bind: "up,down", title: "Choose nothing", group: "Form", run: letGo },
                { bind: "return", title: "Select answer", group: "Form", run: chosen(selectOption) },
                {
                  bind: "escape",
                  title: "Dismiss form",
                  group: "Form",
                  run: ready(cancel),
                },
              ]),
      ],
    }
  })

  // What Enter does on a page that has no answers of its own: go to the link, or send the form.
  const action = () => (
    <text
      fg={store.selected === 0 ? theme.text.formfield.focused : theme.text.formfield.base}
      onMouseUp={() => {
        if (guard.open()) setStore("selected", 0)
      }}
    >
      {store.selected === 0 ? "› " : "  "}
      {actionLabel()}
    </text>
  )

  return (
    <box
      backgroundColor={theme.background.raised.base}
      border={["left"]}
      borderColor={theme.background.action.primary.focused}
      customBorderChars={SplitBorder.customBorderChars}
    >
      <box gap={1} paddingLeft={1} paddingRight={3} paddingTop={1} paddingBottom={1}>
        <box paddingLeft={1}>
          <text fg={theme.text.muted}>{props.form.title}</text>
        </box>
        <Show when={message()}>
          <box paddingLeft={1}>
            <text fg={theme.text.base}>{message()}</text>
          </box>
        </Show>
        <Show when={!single() && !tabbed()}>
          <box flexDirection="row" gap={3} paddingLeft={1}>
            <text fg={theme.text.muted}>
              {confirm() ? "Review" : `Field ${Math.min(store.tab, fields().length - 1) + 1} of ${fields().length}`}
            </text>
            <Show when={fields().length > 0}>
              <text fg={theme.text.muted}>
                · {answered()}/{fields().length} completed
              </text>
            </Show>
          </box>
        </Show>
        <Show when={!single() && tabbed()}>
          <box flexDirection="row" paddingLeft={1}>
            <For each={fields()}>
              {(item, index) => {
                const isTab = () => index() === store.tab
                const color = () =>
                  isTab()
                    ? theme.text.base
                    : tabHover() === index()
                      ? theme.text.formfield.focused
                      : theme.text.muted
                return (
                  <box
                    paddingRight={2}
                    backgroundColor={theme.background.raised.base}
                    onMouseOver={() => setTabHover(index())}
                    onMouseOut={() => setTabHover(null)}
                    onMouseUp={() => {
                      if (renderer.getSelection()?.getSelectedText()) return
                      selectTabFromMouse(item)
                    }}
                  >
                    <text fg={color()} attributes={isTab() ? TextAttributes.BOLD : undefined}>
                      {truncate(formLabel(item), 24)}
                    </text>
                  </box>
                )
              }}
            </For>
            <box
              backgroundColor={theme.background.raised.base}
              onMouseOver={() => setTabHover("confirm")}
              onMouseOut={() => setTabHover(null)}
              onMouseUp={() => {
                if (renderer.getSelection()?.getSelectedText()) return
                selectTabFromMouse()
              }}
            >
              <text
                fg={
                  confirm()
                    ? theme.text.base
                    : tabHover() === "confirm"
                      ? theme.text.formfield.focused
                      : theme.text.muted
                }
                attributes={confirm() ? TextAttributes.BOLD : undefined}
              >
                Submit
              </text>
            </box>
          </box>
        </Show>

        <Show when={!confirm() && externalField()}>
          {(external) => (
            <box paddingLeft={1} gap={1}>
              <Show when={external().title}>
                <text fg={theme.text.base}>{external().title}</text>
              </Show>
              <Show when={external().description}>
                <text fg={theme.text.muted}>{external().description}</text>
              </Show>
              <text
                fg={theme.text.action.primary.base}
                onMouseUp={() => {
                  if (renderer.getSelection()?.getSelectedText() || !guard.open()) return
                  setStore("selected", 0)
                }}
              >
                {external().url}
              </text>
              <text
                fg={store.answers[external().key] === true ? theme.text.feedback.success.base : theme.text.muted}
              >
                {store.answers[external().key] === true
                  ? "✓ Acknowledged"
                  : store.externalReady[external().key]
                    ? "Finish on that page, then come back and confirm."
                    : "Open or copy the address, finish on that page, then confirm."}
              </text>
              {action()}
            </box>
          )}
        </Show>

        <Show when={!confirm() && answerField()}>
          <box paddingLeft={1} gap={1}>
            <box>
              <text fg={theme.text.base}>{answerField()!.description ?? formLabel(answerField()!)}</text>
            </box>
            <Show when={textual() ? answerField()!.key : undefined} keyed>
              <box paddingLeft={1}>
                <textarea
                  cursorStyle={cursorStyle()}
                  ref={(val: TextareaRenderable) => {
                    textarea = val
                    val.traits = { status: "ANSWER" }
                    queueMicrotask(() => {
                      if (val.isDestroyed) return
                      val.gotoLineEnd()
                      setInputTarget(val)
                    })
                  }}
                  initialValue={
                    input() || formDisplayValue(answerField()!, store.answers[answerField()!.key], "(none)")
                  }
                  placeholder={placeholder()}
                  placeholderColor={theme.text.muted}
                  minHeight={1}
                  maxHeight={6}
                  textColor={theme.text.base}
                  focusedTextColor={theme.text.base}
                  cursorColor={theme.text.base}
                />
              </box>
            </Show>
            <Show when={!textual()}>
              <box>
                <For each={rows()}>
                  {(row, i) => {
                    const active = () => i() === store.selected
                    const picked = () => {
                      const value = store.answers[answerField()?.key ?? ""]
                      if (Array.isArray(value)) return value.includes(String(row.value))
                      return value === row.value
                    }
                    return (
                      <box
                        // A click chooses, Enter gives the answer; a mouse that passes over does neither.
                        onMouseDown={() => {
                          if (guard.open()) setStore("selected", i())
                        }}
                        onMouseUp={() => {
                          if (renderer.getSelection()?.getSelectedText() || !guard.open()) return
                          if (multi()) selectOption()
                        }}
                      >
                        <box flexDirection="row">
                          <box
                            backgroundColor={theme.background.raised.base}
                            paddingRight={1}
                          >
                            <text
                              fg={active() ? theme.text.formfield.focused : theme.text.muted}
                            >
                              {active() ? "›" : " "}
                            </text>
                          </box>
                          <box
                            backgroundColor={theme.background.raised.base}
                            flexDirection="row"
                          >
                            <Show when={multi()}>
                              <text
                                width={4}
                                flexShrink={0}
                                fg={
                                  active()
                                    ? theme.text.formfield.focused
                                    : picked()
                                      ? theme.text.formfield.selected
                                      : theme.text.muted
                                }
                              >
                                [{picked() ? "✓" : " "}]
                              </text>
                            </Show>
                            <text fg={active() ? theme.text.formfield.focused : theme.text.formfield.base}>
                              {row.label}
                              <span style={{ fg: theme.text.muted }}>{formSuggested(answerField(), row)}</span>
                            </text>
                          </box>
                          <Show when={!multi()}>
                            <text fg={theme.text.formfield.selected}>{picked() ? " ✓" : ""}</text>
                          </Show>
                        </box>
                        <Show when={row.description}>
                          <box paddingLeft={multi() ? 6 : 2}>
                            <text fg={theme.text.muted}>{row.description}</text>
                          </box>
                        </Show>
                      </box>
                    )
                  }}
                </For>
                <Show when={custom()}>
                  <box
                    onMouseDown={() => {
                      if (guard.open()) setStore("selected", rows().length)
                    }}
                    onMouseUp={() => {
                      if (renderer.getSelection()?.getSelectedText() || !guard.open()) return
                      selectOption()
                    }}
                  >
                    <box flexDirection="row">
                      <box
                        backgroundColor={theme.background.raised.base}
                        paddingRight={1}
                      >
                        <text fg={other() ? theme.text.formfield.focused : theme.text.muted}>
                          {other() ? "›" : " "}
                        </text>
                      </box>
                      <box
                        flexDirection="row"
                        flexGrow={1}
                        backgroundColor={theme.background.raised.base}
                      >
                        <Show when={multi()}>
                          <text
                            width={4}
                            flexShrink={0}
                            fg={
                              other()
                                ? theme.text.formfield.focused
                                : customChecked()
                                  ? theme.text.formfield.selected
                                  : theme.text.muted
                            }
                          >
                            [{customChecked() ? "✓" : " "}]
                          </text>
                        </Show>
                        <Show
                          when={store.editing}
                          fallback={
                            <>
                              <text fg={other() ? theme.text.formfield.focused : theme.text.formfield.base}>
                                {input() || "Type your own answer"}
                              </text>
                              <Show when={!multi() && customPicked()}>
                                <text fg={theme.text.formfield.selected}>✓</text>
                              </Show>
                            </>
                          }
                        >
                          <textarea
                            flexGrow={1}
                            cursorStyle={cursorStyle()}
                            ref={(val: TextareaRenderable) => {
                              textarea = val
                              val.traits = { status: "ANSWER" }
                              queueMicrotask(() => {
                                if (val.isDestroyed) return
                                val.setText(input())
                                val.gotoLineEnd()
                                setInputTarget(val)
                              })
                            }}
                            initialValue={input()}
                            placeholder="Type your own answer"
                            placeholderColor={theme.text.muted}
                            minHeight={1}
                            maxHeight={6}
                            textColor={theme.text.formfield.focused}
                            focusedTextColor={theme.text.formfield.focused}
                            cursorColor={theme.text.formfield.focused}
                            onContentChange={(value) => {
                              const current = answerField()
                              if (!current || !textarea || textarea.isDestroyed) return
                              updateCustom(current, typeof value === "string" ? value : textarea.plainText)
                            }}
                          />
                        </Show>
                      </box>
                    </box>
                  </box>
                </Show>
              </box>
            </Show>
          </box>
        </Show>

        <Show when={confirm()}>
          <scrollbox
            maxHeight={reviewMaxHeight()}
            contentOptions={{ minHeight: 0 }}
            scrollbarOptions={{ visible: false }}
            ref={(r: ScrollBoxRenderable) => (review = r)}
          >
            <box
              onSizeChange={function (this: BoxRenderable) {
                setReviewContentHeight(this.height)
              }}
            >
              <For each={fields()}>
                {(item) => {
                  if (item.type === "external") {
                    const acknowledged = () => store.answers[item.key] === true
                    return (
                      <box paddingLeft={1}>
                        <text>
                          <span style={{ fg: theme.text.muted }}>{truncate(formLabel(item), 40)}:</span>{" "}
                          <span
                            style={{
                              fg: acknowledged()
                                ? theme.text.feedback.success.base
                                : theme.text.feedback.error.base,
                            }}
                          >
                            {acknowledged() ? "Acknowledged" : "(acknowledgement required)"}
                          </span>
                        </text>
                      </box>
                    )
                  }
                  const value = () => formDisplayValue(item, store.answers[item.key], "(none)")
                  const answered = () => store.answers[item.key] !== undefined
                  const missing = () => !answered() && item.required === true
                  const invalid = () => formValidateValue(item, store.answers[item.key])
                  return (
                    <box paddingLeft={1}>
                      <text>
                        <span style={{ fg: theme.text.muted }}>{truncate(formLabel(item), 40)}:</span>{" "}
                        <span
                          style={{
                            fg:
                              invalid() || missing()
                                ? theme.text.feedback.error.base
                                : answered()
                                  ? theme.text.base
                                  : theme.text.muted,
                          }}
                        >
                          {invalid() ?? (answered() ? value() : missing() ? "(required)" : "(not answered)")}
                        </span>
                      </text>
                    </box>
                  )
                }}
              </For>
            </box>
          </scrollbox>
          <box paddingLeft={1}>{action()}</box>
        </Show>
      </box>
      <box
        flexDirection="row"
        flexShrink={0}
        gap={1}
        paddingLeft={2}
        paddingRight={3}
        paddingBottom={1}
        justifyContent="space-between"
      >
        <box flexDirection="row" gap={2}>
          <Show when={!single() && !choosing()}>
            <text fg={theme.text.base}>
              {"⇆"} <span style={{ fg: theme.text.muted }}>tab</span>
            </text>
          </Show>
          <Show when={choosing()}>
            <text fg={theme.text.muted}>
              {formHint(confirm() ? "submit" : externalField() ? "link" : multi() ? "tick" : "answer")}
            </text>
          </Show>
          <Show when={confirm() && reviewContentHeight() > reviewMaxHeight()}>
            <text fg={theme.text.base}>
              {"↑↓"} <span style={{ fg: theme.text.muted }}>scroll</span>
            </text>
          </Show>
          <Show when={!choosing()}>
            <text fg={theme.text.base}>
              enter <span style={{ fg: theme.text.muted }}>{actionLabel()}</span>
            </text>
          </Show>
          <Show when={externalField() && store.selected !== FORM_NOTHING}>
            <text fg={theme.text.base} onMouseUp={copyExternal}>
              c <span style={{ fg: theme.text.muted }}>copy</span>
            </text>
          </Show>
          <text fg={theme.text.base} onMouseUp={cancel}>
            esc <span style={{ fg: theme.text.muted }}>{store.editing && !textual() ? "close" : "dismiss"}</span>
          </text>
        </box>
        <Show when={store.error}>
          <text fg={theme.text.feedback.error.base}>{store.error}</text>
        </Show>
      </box>
    </box>
  )
}
