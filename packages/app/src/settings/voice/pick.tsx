import type { JSX } from "solid-js"
import { Show } from "solid-js"
import { Glyph } from "@/openrho/kit"

/** One line of which one is chosen. */
export function Pick(props: {
  icon: JSX.Element
  title: string
  detail?: string
  on: boolean
  disabled?: boolean
  end?: JSX.Element
  onPick: () => void
}) {
  return (
    <div class="rb-li or-voice-pick" classList={{ "or-opens": !props.disabled, "rb-on": props.on }}>
      {props.icon}
      <button
        type="button"
        class="rb-grow or-words or-open"
        role="radio"
        aria-checked={props.on}
        disabled={props.disabled}
        onClick={() => props.onPick()}
      >
        <b class="rb-ell">{props.title}</b>
        <Show when={props.detail}>
          <small>{props.detail}</small>
        </Show>
      </button>
      <span class="or-end">
        {props.end}
        <Show when={props.on}>
          <Glyph name="check" small />
        </Show>
      </span>
    </div>
  )
}

export function ThisComputer() {
  return (
    <span class="rb-ic or-voice-ic">
      <Glyph name="laptop" />
    </span>
  )
}
