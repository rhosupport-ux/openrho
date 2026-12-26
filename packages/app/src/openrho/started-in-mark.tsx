import { Show } from "solid-js"
import type { StartedInProgram } from "./started-in"

/** The mark of the program that started the chat, in its color. The words beside it keep the app's. */
export function StartedInMark(props: { program: StartedInProgram }) {
  return (
    <Show when={props.program.mark}>
      {(mark) => (
        <svg
          class="openrho-started-in-mark"
          viewBox={mark().viewBox}
          aria-hidden="true"
          style={{
            "--started-in-light": props.program.color?.light,
            "--started-in-dark": props.program.color?.dark,
          }}
        >
          <path d={mark().path} fill="currentColor" />
        </svg>
      )}
    </Show>
  )
}
