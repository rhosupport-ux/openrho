import { useT } from "../use-t"
import { goDoes } from "./go-does"
import "./box.css"

// A second press this soon after sending is the end of a double click, not a wish to talk or to stop what was just asked.
const DOUBLE_MS = 500

/** The round button of the message box: talks when there is nothing to send, sends, and stops. */
export function GoButton(props: {
  working: boolean
  words: boolean
  /** A file or a comment stands in the box: that alone can be sent. */
  attached: boolean
  busy: boolean
  disabled: boolean
  sendLabel: string
  stopLabel: string
  onTalk?: () => void
  onSend: () => void
  onStop: () => void
}) {
  const t = useT()
  let sent = Number.NEGATIVE_INFINITY
  const does = () => goDoes(props.working, props.words || props.attached, !!props.onTalk)

  const label = () =>
    does() === "stop" ? props.stopLabel : does() === "talk" ? t("openrho.box.talk") : props.sendLabel

  return (
    <button
      type="button"
      class="or-go rb-metal"
      data-action="composer-submit"
      data-does={does()}
      aria-label={label()}
      title={label()}
      aria-busy={props.busy && does() !== "stop"}
      disabled={does() === "send" && props.disabled}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()

        if (does() !== "send") {
          if (event.timeStamp - sent < DOUBLE_MS) return

          return does() === "talk" ? props.onTalk?.() : props.onStop()
        }

        sent = event.timeStamp
        props.onSend()
      }}
    >
      <i />
      <i />
      <i />
      <i />
      <i />
    </button>
  )
}

/** Stop on its own, while what stands in the box could be sent. */
export function StopButton(props: { label: string; onStop: () => void }) {
  return (
    <button
      type="button"
      class="or-stop"
      data-action="composer-stop"
      aria-label={props.label}
      title={props.label}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        props.onStop()
      }}
    >
      <i />
    </button>
  )
}
