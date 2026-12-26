import { createContext, createSignal, For, onCleanup, Show, useContext, type JSX, type ParentProps } from "solid-js"
import { Portal } from "solid-js/web"
import { Menu as MenuBase } from "@openrho/ui/menu"
import { GLYPHS, type GlyphName } from "./glyphs"
import { createLoadingPresence } from "./loading"
import { useT } from "./use-t"
import "./screens.css"
import "./loading.css"
import automations from "../../vendor/rhobear-design/parts/place-signs/rb-sign-automations.svg"
import memory from "../../vendor/rhobear-design/parts/place-signs/rb-sign-memory.svg"
import pulls from "../../vendor/rhobear-design/parts/place-signs/rb-sign-pulls.svg"
import rooms from "../../vendor/rhobear-design/parts/place-signs/rb-sign-rooms.svg"
import running from "../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"
import skills from "../../vendor/rhobear-design/parts/place-signs/rb-sign-skills.svg"
import { DotPlace } from "./dots"

/** The pieces every drawn place is made of. */

export function Glyph(props: { name: GlyphName; small?: boolean }) {
  return (
    <svg
      class="or-g"
      classList={{ "or-s": props.small, "or-fill": props.name === "play" || props.name === "git" }}
      viewBox="0 0 24 24"
      aria-hidden="true"
      // eslint-disable-next-line solid/no-innerhtml -- our own constant markup
      innerHTML={GLYPHS[props.name]}
    />
  )
}

export function Picture(props: { src: string; size?: "l" | "xl"; face?: boolean }) {
  return (
    <img
      class="rb-ic"
      classList={{ "or-ic-l": props.size === "l", "or-ic-xl": props.size === "xl", "or-face": props.face }}
      src={props.src}
      alt=""
    />
  )
}

/** The body of a place: a column of `narrow` (680) or `wide` (908) width. */
export function Page(props: ParentProps<{ wide?: boolean }>) {
  return (
    <div class="or-in" classList={{ "or-wide": props.wide }}>
      {props.children}
    </div>
  )
}

export function Lead(props: ParentProps) {
  return <p class="or-lead">{props.children}</p>
}

export function Section(props: ParentProps<{ label?: JSX.Element; more?: JSX.Element }>) {
  return (
    <section class="or-grp">
      <Show when={props.label}>
        <div class="rb-label">
          <span>{props.label}</span>
          {props.more}
        </div>
      </Show>
      {props.children}
    </section>
  )
}

export function List(props: ParentProps<{ tight?: boolean; label?: string }>) {
  return (
    <div
      class="or-list"
      classList={{ "or-tight": props.tight }}
      role={props.label ? "group" : undefined}
      aria-label={props.label}
    >
      {props.children}
    </div>
  )
}

/** One line of a list. With `onOpen` its words are a button; what stands at the end keeps its own buttons. */
export function Line(props: {
  /** Where a search result lands. */
  id?: string
  icon?: JSX.Element
  title: JSX.Element
  detail?: JSX.Element
  bad?: boolean
  end?: JSX.Element
  onOpen?: () => void
  under?: JSX.Element
  disabled?: boolean
  /** The one of its list that stands open beside it. */
  picked?: boolean
}) {
  const words = () => (
    <>
      <b class="rb-ell">{props.title}</b>
      <Show when={props.detail}>
        <small classList={{ "or-bad": props.bad }}>{props.detail}</small>
      </Show>
      {props.under}
    </>
  )

  return (
    <div
      id={props.id}
      data-action={props.id}
      data-rb-symbol-row
      class="rb-li"
      classList={{ "or-opens": !!props.onOpen, "or-picked": props.picked }}
    >
      {props.icon}
      <Show when={props.onOpen} fallback={<span class="rb-grow or-words">{words()}</span>}>
        <button
          type="button"
          class="rb-grow or-words or-open"
          disabled={props.disabled}
          aria-current={props.picked ? "true" : undefined}
          onClick={() => props.onOpen?.()}
        >
          {words()}
        </button>
      </Show>
      <span class="or-end">{props.end}</span>
    </div>
  )
}

export function Chevron() {
  return (
    <span class="rb-soft or-chev">
      <Glyph name="right" />
    </span>
  )
}

export function Tag(props: ParentProps<{ tone?: "green" | "amber" | "red" | "blue" | "violet" }>) {
  return (
    <span class="rb-tag" classList={{ [`rb-${props.tone}`]: !!props.tone }}>
      {props.children}
    </span>
  )
}

export function Button(
  props: ParentProps<{
    onClick?: () => void
    kind?: "primary" | "plain" | "danger" | "plain-danger"
    small?: boolean
    disabled?: boolean
    busy?: boolean
    label?: string
    type?: "button" | "submit"
    ref?: (element: HTMLButtonElement) => void
  }>,
) {
  return (
    <button
      ref={props.ref}
      type={props.type ?? "button"}
      class="rb-btn"
      classList={{
        "rb-small": props.small,
        "rb-primary": props.kind === "primary",
        "rb-plain": props.kind === "plain" || props.kind === "plain-danger",
        "rb-danger": props.kind === "danger" || props.kind === "plain-danger",
      }}
      disabled={props.disabled || props.busy}
      aria-busy={props.busy}
      aria-label={props.label}
      onClick={() => props.onClick?.()}
    >
      {props.children}
    </button>
  )
}

export function Toggle(props: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      class="rb-toggle"
      classList={{ "rb-on": props.on }}
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.on)}
    />
  )
}

/** Chips of which one is chosen. */
export function Chips<V extends string>(props: {
  label: string
  value: V
  options: readonly { value: V; label: JSX.Element }[]
  onChange: (value: V) => void
}) {
  return (
    <span class="or-row" role="group" aria-label={props.label}>
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            class="rb-chip or-chip"
            aria-pressed={props.value === option.value}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </span>
  )
}

export function Tabs<V extends string>(props: {
  label: string
  /** The chosen tab, or nothing while a place of its own is open. */
  value: V | undefined
  options: readonly { value: V; label: string }[]
  onChange: (value: V) => void
}) {
  return (
    <nav class="rb-seg or-seg" aria-label={props.label}>
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            aria-pressed={props.value === option.value}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </nav>
  )
}

/** How long a choice may take to be kept before the list shows what really holds. */
const CHOICE_KEPT_MS = 4_000

export function Choose<V extends string>(props: {
  label: string
  value: V
  options: readonly { value: V; label: string }[]
  onChange: (value: V) => void
  disabled?: boolean
}) {
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(timer))

  return (
    <select
      class="rb-input rb-select or-sel"
      aria-label={props.label}
      disabled={props.disabled}
      value={props.value}
      onChange={(event) => {
        const select = event.currentTarget
        const chosen = props.options[select.selectedIndex]

        if (!chosen) return
        props.onChange(chosen.value)
        // A choice that was not taken (a language that did not load, an answer nobody kept) does not stay on show.
        clearTimeout(timer)
        timer = setTimeout(() => (select.value = props.value), CHOICE_KEPT_MS)
      }}
    >
      <For each={props.options}>
        {(option) => (
          <option value={option.value} selected={option.value === props.value}>
            {option.label}
          </option>
        )}
      </For>
    </select>
  )
}

export function Find(props: { label: string; value: string; onInput: (value: string) => void }) {
  return (
    <label class="or-find">
      <Glyph name="search" small />
      <input
        type="search"
        placeholder={props.label}
        aria-label={props.label}
        value={props.value}
        spellcheck={false}
        autocomplete="off"
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
    </label>
  )
}

// The side bar's signs: a place that shows one of these as its picture shows it in our dots, with the wave.
const signs = new Map([
  [automations, "automations"],
  [memory, "memory"],
  [pulls, "pulls"],
  [rooms, "rooms"],
  [running, "running"],
  [skills, "skills"],
] as const)

/** An empty or blocked place: a picture, what it is, and what to press. */
export function Hero(props: ParentProps<{ icon?: string; picture?: JSX.Element; title: string; text: JSX.Element }>) {
  return (
    <div class="or-hero">
      {props.picture ?? (
        <Show when={signs.get(props.icon ?? "")} fallback={<img class="rb-ic" src={props.icon} alt="" />}>
          {(sign) => <DotPlace sign={sign()} />}
        </Show>
      )}
      <h2>{props.title}</h2>
      <p>{props.text}</p>
      <div class="or-row">{props.children}</div>
    </div>
  )
}

export function Back(props: { to: string; onClick: () => void }) {
  return (
    <button type="button" class="or-back" onClick={() => props.onClick()}>
      <Glyph name="left" small />
      {props.to}
    </button>
  )
}

/**
 * Grey shapes while a place loads, in the form of the rows that come; the words are only for a screen reader.
 * `label` keeps a place's own words for a screen reader; the default is "Loading…".
 * The chat list's timing: nothing for 250 ms, in over 200 ms, one light sweep every 1.8 s (loading.ts, loading.css).
 */
export function Loading(props: { rows?: number; label?: string }) {
  const t = useT()
  const loading = createLoadingPresence(() => true)

  return (
    <Show when={loading.present()}>
      <div
        class="or-list"
        data-component="loading-shapes"
        data-visible={loading.shown() || undefined}
        role="status"
        aria-label={props.label ?? t("openrho.panel.loading")}
      >
        <div class="or-sk-sweep" aria-hidden="true">
          <For each={Array.from({ length: props.rows ?? 4 }, (_, index) => index)}>
            {(index) => (
              <div class="rb-li">
                <span class="or-skb" />
                <span class="rb-grow">
                  <span class="or-sk" style={{ width: `${52 - (index % 3) * 9}%` }} />
                  <span class="or-sk or-thin" style={{ width: `${74 - (index % 2) * 16}%` }} />
                </span>
              </div>
            )}
          </For>
        </div>
      </div>
    </Show>
  )
}

export function Failed(props: { text: string; onRetry?: () => void }) {
  const t = useT()

  return (
    <div class="or-list" role="alert">
      <Line
        title={props.text}
        end={
          <Show when={props.onRetry}>
            <Button small onClick={props.onRetry}>
              {t("openrho.panel.retry")}
            </Button>
          </Show>
        }
      />
    </div>
  )
}

/** A question over the place, closed by its own buttons, Escape or a click beside it. */
export function Sheet(
  props: ParentProps<{
    title?: string
    onClose: () => void
    wide?: boolean
    label?: string
    /** Keeps the native scrollbar, so a person sees there is more before they answer. */
    guard?: boolean
  }>,
) {
  let box!: HTMLDivElement

  return (
    <div
      class="or-over"
      ref={(element) =>
        queueMicrotask(() => {
          if (!element.contains(document.activeElement))
            (box.querySelector<HTMLElement>("input, textarea, button, [tabindex]") ?? box).focus()
        })
      }
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        props.onClose()
      }}
    >
      <div
        ref={box}
        class="or-dlg"
        classList={{ "or-dlg-wide": props.wide, "or-guard-sheet": props.guard }}
        role="dialog"
        aria-modal="true"
        aria-label={props.label ?? props.title}
        tabindex={-1}
      >
        <Show when={props.title}>
          <h2>{props.title}</h2>
        </Show>
        {props.children}
      </div>
    </div>
  )
}

/** The three dots at the end of a line. */
export function Menu(props: {
  label: string
  items: readonly { label: string; danger?: boolean; run: () => void }[]
  /** On a page that is dark in the day as well: the menu opens outside that page and would be white. */
  night?: boolean
}) {
  return (
    <MenuBase modal={false} placement="bottom-end">
      <MenuBase.Trigger as="button" type="button" class="or-act" aria-label={props.label}>
        <Glyph name="dots" />
      </MenuBase.Trigger>
      <MenuBase.Portal>
        <MenuBase.Content data-theme={props.night ? "night" : undefined}>
          <For each={props.items}>
            {(item) => (
              <MenuBase.Item classList={{ "or-bad": item.danger }} onSelect={() => item.run()}>
                {item.label}
              </MenuBase.Item>
            )}
          </For>
        </MenuBase.Content>
      </MenuBase.Portal>
    </MenuBase>
  )
}

const Right = createContext<() => HTMLElement | undefined>(() => undefined)

/** The right end of a place's strip, where its one main button stands. */
export function StripProvider(props: { place: () => HTMLElement | undefined; children: JSX.Element }) {
  return <Right.Provider value={props.place}>{props.children}</Right.Provider>
}

export function StripEnd(props: ParentProps) {
  const place = useContext(Right)

  return (
    <Show when={place()} keyed>
      {(mount) => <Portal mount={mount}>{props.children}</Portal>}
    </Show>
  )
}

/** Copies, and says so on the button itself for a moment. */
export function useCopied(write: (value: string) => Promise<void>) {
  const [copied, setCopied] = createSignal<string>()
  let timer: ReturnType<typeof setTimeout> | undefined

  return {
    copied,
    copy: async (value: string) => {
      await write(value)
      setCopied(value)
      clearTimeout(timer)
      timer = setTimeout(() => setCopied(undefined), 1_400)
    },
  }
}
