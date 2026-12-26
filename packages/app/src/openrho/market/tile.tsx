import { Show, type JSX } from "solid-js"

/** One thing to connect: its picture, its name, one line, and what to press. */
export function Tile(props: {
  icon: JSX.Element
  title: string
  detail: JSX.Element
  bad?: boolean
  end?: JSX.Element
  under?: JSX.Element
  /** The line changes while something happens, so it is read out. */
  live?: boolean
}) {
  return (
    <div class="or-card or-con">
      {props.icon}
      <span class="rb-grow or-words">
        <b>{props.title}</b>
        <small class="or-two-lines" classList={{ "or-bad": props.bad }} role={props.live ? "status" : undefined}>
          {props.detail}
        </small>
        {props.under}
      </span>
      <Show when={props.end}>
        <span class="or-end">{props.end}</span>
      </Show>
    </div>
  )
}
