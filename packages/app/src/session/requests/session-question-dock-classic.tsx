import { For, Show, createEffect, createMemo, createUniqueId, onCleanup, onMount, type Component } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@openrho/ui/button"
import { IconButton } from "@openrho/ui/icon-button"
import { Tooltip } from "@openrho/ui/tooltip"
import { DockPrompt } from "@openrho/session-ui/dock-prompt"
import { LinkedText } from "@openrho/session-ui/linked-text"
import { Markdown } from "@openrho/session-ui/markdown"
import { Icon } from "@openrho/ui/icon"
import { useSpring } from "@openrho/ui/motion-spring"
import { frameLoop, observeReducedMotion, prefersReducedMotion, Spring } from "@openrho/ui/motion"
import type { FormInfo } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import { useCommand } from "@/shell/commands/command"
import { useServerSDK } from "@/runtime/server/client"
import { lastKey, MODIFIER_KEYS, SETTLE_MS, TYPING_PAUSE_MS } from "./card-guard"
import { createQuestionDock } from "./question-controller"
import { questionProblem, type QuestionProblem, type QuestionSendAction } from "./question-machine"
import "./question-answer-composer.css"
import { questionEnter, type QuestionSubmitKey } from "./question-keys"
import { fitCustomAnswer, questionSubmitShortcuts } from "./question-submit"
import { useSettings } from "@/settings/model"
import { morph } from "../composer/spring-height"

const IS_MAC = /(Mac|iPod|iPhone|iPad)/.test(navigator.platform)

function Mark(props: { multi: boolean; picked: boolean }) {
  return (
    <span data-slot="question-option-check" aria-hidden="true">
      <span data-slot="question-option-box" data-type={props.multi ? "checkbox" : "radio"} data-picked={props.picked}>
        <Show when={props.multi} fallback={<span data-slot="question-option-radio-dot" />}>
          <Icon name="check" size="normal" />
        </Show>
      </span>
    </span>
  )
}

function Option(props: {
  id?: string
  active?: boolean
  multi: boolean
  picked: boolean
  label: string
  description?: string
  disabled: boolean
  ref?: (el: HTMLDivElement) => void
  onFocus?: VoidFunction
  onClick: VoidFunction
  onKey: (event: KeyboardEvent) => void
}) {
  let pointer: { x: number; y: number } | undefined

  return (
    <div
      ref={props.ref}
      id={props.id}
      data-slot="question-option"
      data-active={props.active || undefined}
      data-picked={props.picked}
      data-disabled={props.disabled}
      role={props.id ? "option" : props.multi ? "checkbox" : "radio"}
      aria-selected={props.id ? props.picked : undefined}
      aria-checked={props.id ? undefined : props.picked}
      aria-disabled={props.disabled}
      tabindex={props.id ? undefined : props.disabled ? -1 : 0}
      onFocus={props.onFocus}
      onPointerDown={(event) => (pointer = { x: event.clientX, y: event.clientY })}
      onClick={(event) => {
        const moved = pointer && (event.clientX !== pointer.x || event.clientY !== pointer.y)

        pointer = undefined

        if (props.disabled) return

        const selection = window.getSelection()

        // Padding and nonselectable marks can retain an old highlight without selecting text.
        if (
          event.detail > 0 &&
          (moved || event.shiftKey) &&
          !(event.target instanceof Element && event.target.closest('[data-slot="question-option-check"]')) &&
          selection &&
          !selection.isCollapsed &&
          selection.getRangeAt(0).intersectsNode(event.currentTarget)
        )
          return

        props.onClick()
      }}
      onKeyDown={(event) => {
        if (!props.id && !props.disabled) props.onKey(event)
      }}
    >
      <Mark multi={props.multi} picked={props.picked} />
      <span data-slot="question-option-main">
        <span data-slot="option-label">
          <bdi>{props.label}</bdi>
        </span>
        <Show when={props.description}>
          <span data-slot="option-description">
            <bdi>{props.description}</bdi>
          </span>
        </Show>
      </span>
    </div>
  )
}

export const SessionQuestionDockClassic: Component<{
  request: FormInfo
  onSubmit?: () => void
  // Answers from the composer: preset answers above, a custom answer field with the actions below.
  composer?: boolean
  respond?: (action: QuestionSendAction) => void
}> = (props) => {
  const language = useLanguage()
  const command = useCommand()
  const settings = useSettings()
  // The New question UI sends with Enter, as the chat composer does; the submit key setting is the classic dock's.
  const submitKey = (): QuestionSubmitKey => (props.composer ? "enter" : settings.general.questionSubmitKey())

  const form = createQuestionDock({
    ...(props.respond ? { respond: props.respond } : { sdk: useServerSDK() }),
    language,
    request: () => props.request,
    onSubmit: () => props.onSubmit?.(),
  })

  const questions = form.questions

  const total = createMemo(() => questions().length)

  const [store, setStore] = createStore({
    editing: false,
    // The question whose answer the user tried to send while it would be rejected; its problem shows until fixed.
    // SAFETY: widens the initial undefined to the type of a question's index.
    checked: undefined as number | undefined,
    // The answer Tab went to in the composer's list, which keeps focus. Only Enter gives it.
    // SAFETY: widens the initial undefined to the type of a highlighted answer's index.
    activeOption: undefined as number | undefined,
    keyboard: false,
    reducedMotion: prefersReducedMotion(),
    focus: 0,
    minimized: false,
    optionsHeight: 180,
  })

  onCleanup(observeReducedMotion(() => setStore("reducedMotion", prefersReducedMotion())))

  let root: HTMLDivElement | undefined
  let detailsRef: HTMLDivElement | undefined
  let optionsRef: HTMLDivElement | undefined
  let customRef: HTMLButtonElement | undefined
  let customInput: HTMLTextAreaElement | undefined
  let dismissRef: HTMLButtonElement | undefined
  let foldRef: HTMLButtonElement | undefined
  let optsRef: HTMLDivElement[] = []
  let focusFrame: number | undefined

  const question = createMemo(() => questions()[form.tab()])
  const options = createMemo(() => question()?.options ?? [])
  const input = () => form.draft(form.tab()).customText
  const on = () => form.draft(form.tab()).customSelected
  const multi = createMemo(() => question()?.multiple === true)
  const count = createMemo(() => options().length + (props.composer ? 0 : 1))

  const summary = createMemo(() => {
    if (total() === 1) return language.t("session.question.title")
    const n = Math.min(form.tab() + 1, total())

    return language.t("session.question.progress", { current: n, total: total() })
  })

  const customLabel = () => language.t("ui.question.custom.answerPlaceholder")

  const answerLabel = () => (props.composer ? language.t("ui.question.custom.placeholder") : customLabel())

  const customChosen = () => on() && !!input().trim()

  const allowCustom = () => !props.composer || question()?.custom === true
  // One question with one answer to pick: the tap on it is the answer, so a button to send it would be a second step.
  const tapSends = () => !!props.composer && total() === 1 && !multi() && !allowCustom()

  const problemText = (value: QuestionProblem) => {
    if (value.type === "required") return language.t("session.question.problem.required")

    return language.plural(
      value.type === "min" ? "session.question.problem.min" : "session.question.problem.max",
      value.count,
    )
  }

  const problem = createMemo((): QuestionProblem | undefined => {
    const spec = question()

    if (!spec || store.checked !== form.tab()) return undefined
    const draft = form.draft(form.tab())

    // An Enter that sends nothing says why, also where the question may stay open.
    if (!customChosen() && !draft.selected.length) return questionProblem(spec, draft) ?? { type: "required" }

    return props.composer ? questionProblem(spec, draft) : undefined
  })

  const activeOption = () => store.activeOption

  const setActiveOption = (index: number | undefined) => setStore("activeOption", index)

  const listID = createUniqueId()

  const questionID = `${listID}-question`

  const optionID = (index: number) => `${listID}-${form.tab()}-${index}`

  const activeDescendant = () => {
    const index = activeOption()

    return index === undefined ? undefined : optionID(index)
  }

  const last = createMemo(() => form.tab() >= total() - 1)

  const lastLabel = () => language.t(props.composer ? "ui.promptInput.send" : "ui.common.submit")

  const advanceLabel = () => (last() ? lastLabel() : language.t("ui.common.next"))

  const collapse = useSpring(
    () => (store.minimized ? 1 : 0),
    { visualDuration: 0.3, bounce: 0 },
    () => (store.reducedMotion || store.keyboard ? store.minimized : undefined),
  )

  const hidden = createMemo(() => Math.max(0, Math.min(1, collapse())))
  const optionsOff = createMemo(() => hidden() > 0.98)

  const measure = () => {
    if (!root) return

    if (customInput) fitCustomAnswer(customInput)

    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] > .scroll-view__viewport')
    const head = scroller instanceof HTMLElement ? scroller.firstElementChild : undefined

    const top =
      head instanceof HTMLElement && head.classList.contains("sticky")
        ? head.getBoundingClientRect().bottom
        : scroller instanceof HTMLElement
          ? scroller.getBoundingClientRect().top
          : 0

    const dock = root.closest('[data-component="session-composer-dock"]')
    // In the app this row can have zero height and overflow upward; the containing panel bounds the question.
    const column = bounds(dock?.parentElement)
    const parent = dock?.parentElement?.getBoundingClientRect()
    const edge = parent && parent.width > 0 ? parent.bottom : Infinity
    const view = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : Infinity
    const bottom = Math.min(window.innerHeight, view, column?.bottom ?? Infinity, edge)

    const around =
      dock instanceof HTMLElement
        ? Math.max(0, dock.getBoundingClientRect().height - root.getBoundingClientRect().height)
        : 0

    const gap = 8
    const max = Math.max(240, Math.floor(bottom - Math.max(0, top, column?.top ?? 0) - around - gap))
    root.style.setProperty("--question-prompt-max-height", `${max}px`)
  }

  const clamp = (i: number) => Math.max(0, Math.min(count() - 1, i))

  const reveal = (row: HTMLElement | null | undefined) => {
    if (!row || !optionsRef) return
    optionsRef.scrollTop = Math.min(
      row.offsetTop,
      Math.max(optionsRef.scrollTop, row.offsetTop + row.offsetHeight - optionsRef.clientHeight),
    )
  }

  const focusField = () => {
    if (!matchMedia("(pointer: coarse)").matches) customInput?.focus({ preventScroll: true })
  }

  // When this question came up, when a letter last came, and whether a sentence is still under way that the person began
  // in the chat draft before the question was there.
  let shown = performance.now()

  let typed = Number.NEGATIVE_INFINITY

  let midway = false

  const early = () => performance.now() - shown < SETTLE_MS

  const ready = (event: KeyboardEvent) =>
    !event.repeat && !midway && performance.now() - Math.max(shown, typed) >= SETTLE_MS

  // A typed answer goes with the Enter right behind it, but not with the one that ends the chat draft's sentence.
  const readyField = (event: KeyboardEvent) => !event.repeat && !midway && !early()

  // What is typed or pasted on the answers chooses none of them: it goes on in the answer's own field, if it has one.
  const writeOn = () => {
    setActiveOption(undefined)

    if (!allowCustom() || !customInput) return optionsRef?.focus({ preventScroll: true })
    customInput.focus({ preventScroll: true })
    customInput.setSelectionRange(customInput.value.length, customInput.value.length)
  }

  // Where a question starts: on its answers with none of them chosen, or in the field when it has none or already holds
  // a typed answer.
  const land = () => {
    setActiveOption(undefined)

    if (allowCustom() && (options().length === 0 || (on() && input()))) return focusField()
    optionsRef?.focus({ preventScroll: true })
  }

  const focus = (i: number) => {
    const next = clamp(i)
    setStore("focus", next)

    if (store.editing) return

    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
    focusFrame = requestAnimationFrame(() => {
      focusFrame = undefined
      const el = next === options().length ? customRef : optsRef[next]
      el?.focus({ preventScroll: true })
      reveal(el?.closest<HTMLElement>('[data-slot="question-option"]'))
    })
  }

  onMount(() => {
    let raf: number | undefined

    const update = () => {
      if (raf !== undefined) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        raf = undefined
        measure()
      })
    }

    measure()
    makeEventListener(window, "resize", update)

    if (window.visualViewport) {
      makeEventListener(window.visualViewport, "resize", update)
      makeEventListener(window.visualViewport, "scroll", update)
    }

    const dock = root?.closest('[data-component="session-composer-dock"]')
    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] > .scroll-view__viewport')
    createResizeObserver([dock, scroller, customInput], update)

    onCleanup(() => {
      if (raf !== undefined) cancelAnimationFrame(raf)
    })

    if (root) watch(root)
    land()
  })

  // Focus moves to the arriving question while someone may still be typing. Until a pause or a click their keys belong to
  // that sentence: letters are kept in the field, and no key answers, not even the Cmd/Ctrl+Enter that sends a draft.
  const watch = (el: HTMLElement) => {
    let last = lastKey()

    midway = performance.now() - last < TYPING_PAUSE_MS
    makeEventListener(el, "pointerdown", () => (midway = false), { capture: true })
    makeEventListener(
      el,
      "keydown",
      (event) => {
        if (MODIFIER_KEYS.has(event.key)) return
        const now = performance.now()

        midway &&= now - last < TYPING_PAUSE_MS
        last = now
      },
      { capture: true },
    )
  }

  createEffect(() => {
    const el = optionsRef

    if (!el) return
    const update = () => setStore("optionsHeight", (height) => Math.max(height, el.scrollHeight))
    update()
    createResizeObserver(el, update)
  })

  onCleanup(() => {
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
  })

  // The custom answer's field fits its text as it is typed and when another question's answer shows in it.
  createEffect(() => {
    input()

    if (customInput) fitCustomAnswer(customInput)
  })

  const sending = form.busy

  // On the answers Enter gives the chosen one, so the key that sends from anywhere is Cmd/Ctrl+Enter.
  const shortcuts = createMemo(() =>
    questionSubmitShortcuts(options().length > 0 ? "mod+enter" : submitKey(), IS_MAC, language.t("common.key.ctrl")),
  )

  const backShortcut = () => (IS_MAC ? "⌘[" : `${language.t("common.key.alt")}+←`)

  const reject = form.dismiss

  const picked = (answer: string) => form.draft(form.tab()).selected.includes(answer)

  const customToggle = () => {
    if (sending()) return
    setStore("focus", options().length)

    if (props.composer || !multi() || !on()) {
      form.selectCustom()
      setStore("editing", true)
      customInput?.focus()

      return
    }

    form.deselectCustom()
    setStore("editing", false)
    focus(options().length)
  }

  // Every key on the answers, in both looks. Only Tab chooses and only Enter gives the chosen one, or ticks it among
  // several. Any other key lets the choice go.
  const answerKeys = (event: KeyboardEvent, focused?: number) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return

    if (MODIFIER_KEYS.has(event.key) || event.altKey || event.metaKey || event.ctrlKey) return
    const active = props.composer ? activeOption() : focused
    const enter = questionEnter(event, submitKey())

    if (event.key === "Tab") {
      if (sending() || !ready(event)) return event.preventDefault()

      // The older look has every answer as a stop of its own, so the browser walks.
      if (!props.composer) return
      const next = event.shiftKey ? (active ?? -1) - 1 : (active ?? -1) + 1

      if (active === undefined && event.shiftKey) return

      if (next >= options().length) return setActiveOption(undefined)
      event.preventDefault()

      if (next < 0) return setActiveOption(undefined)
      setActiveOption(next)
      reveal(optsRef[next])

      return
    }

    if (enter) {
      event.preventDefault()

      if (sending() || active === undefined || !ready(event)) return

      if (enter === "submit" && !multi()) return commit(active)

      return selectOption(active)
    }

    if (event.key === "Escape") return

    if (event.key === " ") event.preventDefault()

    if (event.key.length === 1) typed = performance.now()

    if (event.key.length === 1 && event.key !== " ") return writeOn()
    setActiveOption(undefined)

    if (focused !== undefined) optionsRef?.focus({ preventScroll: true })
  }

  const paste = (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData("text/plain")

    if (event.target === customInput || !text) return
    event.preventDefault()
    typed = performance.now()

    if (allowCustom() && !sending()) form.input(input() + text)
    writeOn()
  }

  const nav = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return

    if (event.key === "Escape") {
      event.preventDefault()

      if (ready(event)) reject()

      return
    }

    const previous = IS_MAC
      ? event.metaKey && !event.ctrlKey && !event.altKey && event.key === "["
      : event.altKey && !event.ctrlKey && !event.metaKey && event.key === "ArrowLeft"

    if (previous) {
      if (event.repeat) return
      event.preventDefault()
      back()

      return
    }

    const mod = (event.metaKey || event.ctrlKey) && !event.altKey

    if (mod && event.key === "Enter") {
      event.preventDefault()

      if (event.target === customInput ? readyField(event) : ready(event)) enterAnswer()
    }
  }

  const selectOption = (optIndex: number) => {
    if (sending()) return
    const opt = options()[optIndex]

    if (!opt) return
    setStore("editing", false)
    form.pick(opt.value)
  }

  const commitCustom = () => {
    setStore("editing", false)
    focus(options().length)
  }

  // The submit key on an answer picks it first on a single-choice question; on a multiple-choice one, it moves on with
  // the answers already marked.
  const commit = (optIndex: number) => {
    if (sending()) return

    if (!multi()) selectOption(optIndex)
    keyNext()
  }

  // The submit key on the custom answer's toggle opens its field while it is still empty on a single-choice question,
  // since there is nothing to pick yet.
  const commitCustomToggle = () => {
    if (sending()) return

    if (multi()) return keyNext()

    if (!input().trim()) return customToggle()
    form.selectCustom()
    keyNext()
  }

  const holdsFocus = (row: HTMLElement | undefined) => !!row && row === document.activeElement

  // The keys that send: the answer Tab went to, or what is already picked or typed.
  const enterAnswer = () => {
    const active = document.activeElement === optionsRef ? activeOption() : optsRef.findIndex(holdsFocus)

    if (active !== undefined && active >= 0) return commit(active)

    keyNext()
  }

  // Every key that sends or moves on passes here: with nothing chosen and no words, it does neither.
  const keyNext = () => {
    if (!customChosen() && !form.draft(form.tab()).selected.length) return setStore("checked", form.tab())
    next()
  }

  const next = () => {
    if (sending()) return

    if (store.editing && !props.composer) commitCustom()

    // Sending from the last question goes back to the first one the server would reject.
    if (props.composer) {
      const spec = question()

      if (spec && questionProblem(spec, form.draft(form.tab()))) return setStore("checked", form.tab())

      const first = last() ? questions().findIndex((item, index) => questionProblem(item, form.draft(index))) : -1

      if (first >= 0) {
        jump(first)
        setStore("checked", first)

        return
      }
    }

    if (form.tab() >= total() - 1) {
      form.reply()

      return
    }

    jump(form.tab() + 1)
  }

  const back = () => {
    if (sending() || form.tab() <= 0) return
    jump(form.tab() - 1)
  }

  const jump = (tab: number) => {
    if (sending() || tab === form.tab()) return

    const body = root?.querySelector<HTMLElement>('[data-slot="question-body"]')

    const from = body?.getBoundingClientRect().height

    setActiveOption(undefined)
    form.selectTab(tab)
    shown = performance.now()
    setStore("editing", false)

    if (detailsRef) detailsRef.scrollTop = 0

    if (optionsRef) {
      optionsRef.scrollTop = 0
      setStore("optionsHeight", optionsRef.scrollHeight)
    }

    if (props.composer && body && from !== undefined) resize(body, from)

    // Folded, switching questions only changes the header, so focus stays on the dash that was pressed.
    if (!store.minimized) land()
  }

  let stopResize: (() => void) | undefined

  // Switching questions springs the card from the old question's height to the new one's, on the composer docks' height
  // spring, and the card's edge clips the new question while it moves. The target is read each frame, so a question
  // whose Markdown renders late still lands on its height, and a switch mid-way starts from the height shown.
  const resize = (body: HTMLElement, from: number) => {
    stopResize?.()

    if (store.reducedMotion) return
    const spring = Spring.fromDuration(from, morph())

    let first = true

    const stop = () => {
      remove()
      stopResize = undefined
      ;["height", "flex", "overflow"].forEach((prop) => body.style.removeProperty(prop))
    }

    // The card grows to fill the dock, which would override a height, so it holds its own size while it moves.
    body.style.flex = "none"
    body.style.overflow = "clip"
    body.style.height = `${from}px`

    const remove = frameLoop.add((dt) => {
      if (!body.isConnected) {
        stop()

        return false
      }

      // Read with the card's own layout, so the target keeps the dock's height limit.
      ;["height", "flex"].forEach((prop) => body.style.removeProperty(prop))
      spring.set(body.getBoundingClientRect().height)

      // Questions of the same size can still differ by a pixel or two, which a spring would only creep across.
      const settled = first && Math.abs(spring.target - from) < 4
      first = false

      const value = spring.step(dt)

      if (settled || (value === spring.target && spring.velocity === 0)) {
        stop()

        return false
      }

      body.style.flex = "none"
      body.style.height = `${value}px`

      return true
    })

    stopResize = stop
  }

  onCleanup(() => stopResize?.())

  command.register("session.question.back", () => [
    {
      id: "session.question.back",
      title: language.t("ui.common.back"),
      keybind: IS_MAC ? "mod+[" : "alt+arrowleft",
      hidden: true,
      // Stay registered while sending so the shortcut does not fall through to history navigation.
      disabled: form.tab() <= 0,
      when: () => form.tab() > 0,
      onSelect: back,
    },
  ])

  const minimize = () => {
    if (sending() || store.minimized) return

    if (optionsRef) setStore("optionsHeight", optionsRef.offsetHeight)

    setStore("editing", false)
    setStore("minimized", true)

    // The answers turn inert, so focus in them, or already dropped to the page by a press on the header, moves to the fold
    // button.
    if (props.composer && (root?.contains(document.activeElement) || document.activeElement === document.body))
      foldRef?.focus({ preventScroll: true, focusVisible: store.keyboard })
  }

  const restore = () => {
    if (sending() || !store.minimized) return
    setStore("minimized", false)
    land()
  }

  const toggleFold = () => (store.minimized ? restore() : minimize())

  // In the New question UI the whole header folds and unfolds the question, as its fold button does. Its links and
  // buttons keep their own clicks, and selecting its text doesn't fold it.
  const foldFromHeader = (event: MouseEvent) => {
    if (!props.composer || !(event.target instanceof Element)) return

    if (
      !event.target.closest('[data-slot="question-header"]') ||
      event.target.closest('a, button, [data-slot="question-header-actions"]')
    )
      return

    if (window.getSelection()?.isCollapsed === false) return

    toggleFold()
  }

  const customField = () => (
    <textarea
      ref={(el) => (customInput = el)}
      class="question-custom-field"
      data-slot="question-custom-input"
      data-scrollable={props.composer || undefined}
      rows={1}
      dir="auto"
      aria-label={answerLabel()}
      aria-describedby={props.composer ? questionID : undefined}
      placeholder={answerLabel()}
      data-unchosen={(props.composer && !on() && !!input().trim()) || undefined}
      value={input()}
      disabled={sending()}
      onFocus={() => {
        if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
        focusFrame = undefined
        setStore("focus", clamp(options().length))
        setStore("editing", true)
        setActiveOption(undefined)
      }}
      onClick={() => {
        if (!props.composer || input().trim()) form.selectCustom()
      }}
      onBlur={() => setStore("editing", false)}
      onKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229) return

        if (e.key === "Escape" && !props.composer) {
          e.preventDefault()
          setStore("editing", false)
          focus(options().length)

          return
        }

        // Escape leaves the field for the answers, or for Dismiss without any, so a second Escape dismisses.
        if (e.key === "Escape") {
          e.preventDefault()

          if (options().length === 0) return dismissRef?.focus()
          optionsRef?.focus({ preventScroll: true })

          return
        }

        if ((e.metaKey || e.ctrlKey) && !e.altKey) return

        // The other Enter starts a new line, as the field does by itself.
        if (questionEnter(e, submitKey()) !== "submit") return
        e.preventDefault()

        if (readyField(e)) keyNext()
      }}
      onInput={(e) => form.input(e.currentTarget.value)}
    />
  )

  return (
    <div
      data-component="session-question-dock"
      data-keyboard={store.keyboard}
      data-composer={props.composer || undefined}
      data-minimized={store.minimized || undefined}
      onPointerDown={() => setStore("keyboard", false)}
      onKeyDown={() => setStore("keyboard", true)}
      onClick={foldFromHeader}
      onPaste={paste}
    >
      <DockPrompt
        kind="question"
        ref={(el) => (root = el)}
        onKeyDown={nav}
        header={
          <>
            <div data-slot="question-header-top">
              <Show when={!props.composer}>
                <div data-slot="question-header-title">
                  <bdi>{summary()}</bdi>
                </div>
              </Show>
              <div data-slot="question-header-actions">
                <div data-slot="question-fold-swap">
                  <Show when={props.composer && !store.minimized}>
                    <button
                      ref={(el) => (foldRef = el)}
                      type="button"
                      data-slot="question-fold-toggle"
                      disabled={sending()}
                      onClick={minimize}
                      aria-expanded="true"
                      aria-label={language.t("session.question.minimize")}
                    >
                      <Icon name="chevron-down" size="normal" />
                    </button>
                  </Show>
                  <Show when={total() > 1}>
                    <div data-slot="question-progress">
                      <For each={questions()}>
                        {(_, i) => (
                          <button
                            type="button"
                            data-slot="question-progress-segment"
                            data-active={i() === form.tab()}
                            data-answered={form.answered(i())}
                            disabled={sending()}
                            onClick={() => jump(i())}
                            aria-label={language.t("session.question.number", { number: i() + 1 })}
                            aria-current={i() === form.tab() ? "step" : undefined}
                          >
                            <span data-slot="question-progress-bar" aria-hidden="true" />
                          </button>
                        )}
                      </For>
                    </div>
                  </Show>
                </div>
                <div class="flex items-center">
                  <Show when={!props.composer}>
                    <IconButton
                      icon={<Icon name="chevron-down" size="normal" />}
                      variant="ghost"
                      size="large"
                      disabled={sending()}
                      style={{ transform: `rotate(${hidden() * 180}deg)` }}
                      onClick={store.minimized ? restore : minimize}
                      aria-label={language.t(
                        store.minimized ? "session.question.restore" : "session.question.minimize",
                      )}
                    />
                  </Show>
                  {/* Folded, a visible button unfolds the question, beside × rather than over the dashes, which still switch
                      questions. */}
                  <Show when={props.composer && store.minimized}>
                    <Tooltip placement="top" value={language.t("session.question.restore")}>
                      <IconButton
                        ref={(el) => (foldRef = el)}
                        icon={<Icon name="chevron-down" size="normal" />}
                        variant="ghost"
                        size="large"
                        disabled={sending()}
                        style={{ transform: "rotate(180deg)" }}
                        onClick={restore}
                        aria-expanded="false"
                        aria-label={language.t("session.question.restore")}
                      />
                    </Tooltip>
                  </Show>
                  <Show when={props.composer}>
                    <Tooltip placement="top" value={language.t("ui.common.dismiss")}>
                      <IconButton
                        ref={(el) => (dismissRef = el)}
                        icon={<Icon name="close" size="normal" />}
                        variant="ghost"
                        size="large"
                        disabled={sending()}
                        onClick={reject}
                        aria-label={language.t("ui.common.dismiss")}
                        aria-keyshortcuts="Escape"
                      />
                    </Tooltip>
                  </Show>
                </div>
              </div>
            </div>
            <div
              data-slot="question-details"
              data-scrollable={!store.minimized || undefined}
              ref={(el) => (detailsRef = el)}
            >
              <div
                data-slot="question-text"
                id={props.composer ? questionID : undefined}
                style={{
                  display: store.minimized ? "-webkit-box" : undefined,
                  "-webkit-line-clamp": store.minimized ? (props.composer ? "2" : "3") : undefined,
                  "-webkit-box-orient": store.minimized ? "vertical" : undefined,
                  overflow: store.minimized ? "hidden" : undefined,
                }}
              >
                <Show
                  when={props.composer}
                  fallback={
                    <bdi>
                      <LinkedText text={question()?.question ?? ""} />
                    </bdi>
                  }
                >
                  <Markdown text={question()?.question ?? ""} />
                </Show>
              </div>
              <Show when={problem()}>
                {(item) => (
                  <div data-slot="question-problem" role="status">
                    {problemText(item())}
                  </div>
                )}
              </Show>
              <Show when={!props.composer && !store.minimized}>
                <div data-slot="question-hint">
                  {language.t(multi() ? "ui.question.classic.multiHint" : "ui.question.singleHint")}
                </div>
              </Show>
              <Show when={options().length > 0 && !store.minimized}>
                <div data-slot="question-hint" data-keys>
                  {language.t(multi() ? "session.question.keys.multi" : "session.question.keys")}
                </div>
              </Show>
            </div>
          </>
        }
        footer={
          <>
            <Show when={props.composer && allowCustom() && options().length > 0}>
              <button
                type="button"
                data-slot="question-custom-mark"
                data-shown={store.editing || !!input().trim() || undefined}
                role={multi() ? "checkbox" : "radio"}
                aria-checked={customChosen()}
                aria-label={answerLabel()}
                disabled={sending() || !input().trim()}
                // A click leaves focus where it was, so it never pulls it out of the field or the list. Tab reaches it.
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (multi() && customChosen()) return form.deselectCustom()
                  form.selectCustom()
                }}
                onKeyDown={(event) => {
                  if (event.ctrlKey || event.metaKey || questionEnter(event, submitKey()) !== "submit") return
                  event.preventDefault()

                  if (ready(event)) keyNext()
                }}
              >
                <Mark multi={multi()} picked={customChosen()} />
              </button>
            </Show>
            <Show when={props.composer && allowCustom()}>{customField()}</Show>
            <Show when={!props.composer}>
              <Button variant="ghost" size="large" disabled={sending()} onClick={reject} aria-keyshortcuts="Escape">
                {language.t("ui.common.dismiss")}
              </Button>
            </Show>
            <div data-slot="question-footer-actions" classList={{ hidden: tapSends() }}>
              <Show when={form.tab() > 0 && !props.composer}>
                <Tooltip
                  placement="top"
                  value={
                    <>
                      {language.t("ui.common.back")}
                      <span style={{ opacity: 0.6 }}>{backShortcut()}</span>
                    </>
                  }
                >
                  <Button
                    variant="neutral"
                    size="large"
                    disabled={sending()}
                    onClick={back}
                    aria-keyshortcuts={IS_MAC ? "Meta+[" : "Alt+ArrowLeft"}
                  >
                    {language.t("ui.common.back")}
                  </Button>
                </Tooltip>
              </Show>
              <Tooltip
                placement="top"
                value={
                  <>
                    {advanceLabel()}
                    <span style={{ opacity: 0.6 }}>{shortcuts().label}</span>
                  </>
                }
              >
                <Button
                  variant={last() ? (props.composer ? "submit" : "contrast") : "neutral"}
                  size={props.composer ? "normal" : "large"}
                  disabled={sending()}
                  onClick={next}
                  aria-label={advanceLabel()}
                  aria-keyshortcuts={shortcuts().aria}
                >
                  <span data-slot="question-advance-labels" aria-hidden="true">
                    <span data-slot="question-advance-label" data-active={!last()}>
                      {language.t("ui.common.next")}
                    </span>
                    <span data-slot="question-advance-label" data-active={last()}>
                      {lastLabel()}
                    </span>
                  </span>
                </Button>
              </Tooltip>
            </div>
          </>
        }
      >
        <div
          ref={(el) => (optionsRef = el)}
          id={props.composer && options().length > 0 ? listID : undefined}
          data-slot="question-options"
          data-browsing={activeOption() !== undefined || undefined}
          data-scrollable
          role={props.composer ? (options().length > 0 ? "listbox" : undefined) : multi() ? "group" : "radiogroup"}
          aria-multiselectable={props.composer && multi() ? true : undefined}
          aria-label={!props.composer || options().length > 0 ? question()?.question : undefined}
          aria-activedescendant={props.composer ? activeDescendant() : undefined}
          tabindex={props.composer ? (options().length > 0 ? 0 : undefined) : -1}
          onKeyDown={(event) => {
            if (props.composer || event.target === event.currentTarget) answerKeys(event)
          }}
          onFocusOut={(event) => {
            const next = event.relatedTarget

            if (props.composer && !(next instanceof Node && event.currentTarget.contains(next)))
              setActiveOption(undefined)
          }}
          inert={store.minimized}
          aria-hidden={store.minimized || optionsOff() ? "true" : undefined}
          classList={{ "pointer-events-none": hidden() > 0.1 }}
          style={{
            "max-height": hidden() > 0 ? `${Math.max(0, store.optionsHeight * (1 - hidden()))}px` : undefined,
            opacity: `${Math.max(0, Math.min(1, 1 - hidden()))}`,
            visibility: optionsOff() && store.minimized ? "hidden" : "visible",
          }}
        >
          <For each={options()}>
            {(opt, i) => (
              <Option
                id={props.composer ? optionID(i()) : undefined}
                active={activeOption() === i()}
                multi={multi()}
                picked={picked(opt.value)}
                label={opt.label}
                description={opt.description}
                disabled={sending()}
                ref={(el) => (optsRef[i()] = el)}
                onFocus={() => setStore("focus", i())}
                onClick={() => {
                  if (early()) return

                  if (props.composer && !multi()) return commit(i())
                  selectOption(i())
                }}
                onKey={(event) => answerKeys(event, i())}
              />
            )}
          </For>

          <Show when={!props.composer}>
            <div
              data-slot="question-option"
              data-custom="true"
              data-picked={on()}
              data-editing={store.editing}
              data-disabled={sending()}
              onClick={(event) => {
                if (event.target !== event.currentTarget || sending()) return
                setStore("focus", options().length)
                form.selectCustom()
                setStore("editing", true)
                customInput?.focus()
              }}
            >
              <button
                type="button"
                ref={customRef}
                data-slot="question-custom-toggle"
                role={multi() ? "checkbox" : "radio"}
                aria-checked={on()}
                aria-label={customLabel()}
                disabled={sending()}
                onFocus={() => setStore("focus", options().length)}
                onClick={customToggle}
                onKeyDown={(event) => {
                  if (event.ctrlKey || event.metaKey || questionEnter(event, submitKey()) !== "submit")
                    return answerKeys(event, options().length)
                  event.preventDefault()

                  if (ready(event)) commitCustomToggle()
                }}
              >
                <Mark multi={multi()} picked={on()} />
              </button>
              {customField()}
            </div>
          </Show>
        </div>
      </DockPrompt>
    </div>
  )
}

function bounds(el: Element | null | undefined): DOMRect | undefined {
  if (!el) return undefined

  const rect = el.getBoundingClientRect()

  return rect.height >= 1 ? rect : bounds(el.parentElement)
}
