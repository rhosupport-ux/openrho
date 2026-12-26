import { Glyph } from "../../kit"
import { ClawMark } from "@/openrho/brand"
import { Logo } from "../../logo"
import { onCleanup, onMount, Show, type ParentProps } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { mount } from "../../../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.js"
import "../../../../vendor/rhobear-design/parts/orb-at-work/orb-at-work.css"

export function Orb(props: { state: "searching" | "done"; size?: number }) {
  let place!: HTMLDivElement
  let orb: ReturnType<typeof mount> | undefined
  const language = useLanguage()
  onMount(() => {
    // The word shows where motion is reduced. What a slide awaits comes from outside: nothing is searched for.
    const word = props.state === "searching" ? language.t("openrho.first.waiting") : undefined
    orb = mount(place, { state: props.state, size: props.size, label: false, word })
  })
  onCleanup(() => orb?.destroy())

  return <div ref={place} class="first-orb" aria-hidden="true" />
}

export function IntroSlide(
  props: ParentProps<{
    title: string
    lead?: string
    onNext: () => void
    next?: string
    busy?: boolean
    class?: string
  }>,
) {
  const language = useLanguage()

  return (
    <>
      <main class={`first-step ${props.class ?? ""}`} data-scrollable>
        <section class="first-copy">
          <h1 tabindex={-1}>{props.title}</h1>
          <Show when={props.lead}>
            <p class="first-lead">{props.lead}</p>
          </Show>
        </section>
        <section class="first-stage">{props.children}</section>
      </main>
      <footer class="first-foot">
        <button type="button" class="first-main rb-metal" disabled={props.busy} onClick={props.onNext}>
          {props.next ?? language.t("openrho.first.next")}
        </button>
      </footer>
    </>
  )
}

export function CenterSlide(
  props: ParentProps<{
    title: string
    lead?: string
    onAnother?: () => void
    another?: string
    busy?: boolean
    /** Our orb looking around above the title: something is awaited from outside. */
    orb?: boolean
  }>,
) {
  return (
    <>
      <main class="first-step first-centered" data-scrollable>
        <Show when={props.orb}>
          <Orb state="searching" size={132} />
        </Show>
        <h1 tabindex={-1}>{props.title}</h1>
        <Show when={props.lead}>
          <p class="first-lead">{props.lead}</p>
        </Show>
        <div class="first-center-stage">{props.children}</div>
      </main>
      <Show when={props.onAnother}>
        {(another) => (
          <footer class="first-foot">
            <button type="button" class="first-link" disabled={props.busy} onClick={another()}>
              {props.another}
            </button>
          </footer>
        )}
      </Show>
    </>
  )
}

export function ChoiceRow(props: {
  icon?: string
  /** RHOBEAR's own choice: the claw stands in the picture's place. */
  claw?: boolean
  title: string
  body: string
  onClick: () => void
  pressed?: boolean
  arrow?: boolean
  /** It opens a page in the browser. */
  out?: boolean
  /** Whose name stands on the tile when there is no picture to show. */
  letter?: string
}) {
  return (
    <button type="button" class="first-row" aria-pressed={props.pressed} onClick={props.onClick}>
      <Show when={!props.claw} fallback={<ClawMark class="first-row-icon" />}>
        <Show when={props.icon} fallback={<Show when={props.letter}>{(name) => <Logo name={name()} big />}</Show>}>
          <img class="first-row-icon" src={props.icon} alt="" />
        </Show>
      </Show>
      <span class="first-row-copy">
        <b>{props.title}</b>
        <small>{props.body}</small>
      </span>
      <Show when={props.pressed}>
        <Glyph name="check" />
      </Show>
      <Show when={props.arrow && !props.pressed}>
        <Glyph name="right" />
      </Show>
      <Show when={props.out}>
        <Glyph name="out" />
      </Show>
    </button>
  )
}
