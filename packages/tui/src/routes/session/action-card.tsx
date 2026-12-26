import { createMemo, createSignal, onCleanup, Show, type JSX } from "solid-js"
import { TextAttributes } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import type { SessionMessageAssistantTool } from "@openrho/client"
import { useRhoLook, type RhoState } from "../../component/rho-look"
import { useConfig } from "../../config"
import { actionDuration, actionWords } from "./action-words"
import { stepMark } from "./step-mark"

// One action the agent took, as the Builds app shows it: a card row with a chevron, the title in bold, a muted
// summary, the state word with its dot and the time. Clicking the row opens the detail underneath.

const denial = ["QuestionRejectedError", "rejected permission", "specified a rule", "user dismissed"]

export function actionState(
  part: SessionMessageAssistantTool,
  asking: boolean,
  metadata: Record<string, unknown> = {},
): RhoState {
  if (asking) return "needs-you"
  // A call the person stopped ends as an error whose metadata says so; it was not a failure.
  if (part.state.status === "error" && metadata.interrupted === true) return "stopped"
  if (part.state.status === "error") {
    const message = part.state.error.message
    return denial.some((item) => message.includes(item)) ? "denied" : "failed"
  }
  if (part.state.status === "streaming" || part.state.status === "running") return "running"
  return "done"
}

function useNow(live: () => boolean) {
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => live() && setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  return now
}

export function ActionCard(props: {
  part: SessionMessageAssistantTool
  input: Record<string, unknown>
  metadata: Record<string, unknown>
  asking: boolean
  /** Opens the detail when the card first shows; the person can still close it. */
  open?: boolean
  /** The failure in words, shown in red beside the summary. */
  reason?: string
  children?: JSX.Element
}) {
  const look = useRhoLook()
  const renderer = useRenderer()
  const state = createMemo(() => actionState(props.part, props.asking, props.metadata))
  const [toggled, setToggled] = createSignal<boolean>()
  const open = createMemo(() => toggled() ?? (props.open === true || state() === "needs-you"))
  const now = useNow(() => state() === "running")
  const words = createMemo(() =>
    actionWords({ name: props.part.name, input: props.input, metadata: props.metadata, state: state() }),
  )
  const time = createMemo(() => {
    const start = props.part.time.ran ?? props.part.time.created
    const end = props.part.time.completed ?? (state() === "running" ? now() : undefined)
    return end === undefined ? "" : actionDuration(end - start)
  })
  const reason = createMemo(() => {
    if (props.reason) return props.reason
    if (state() !== "failed" || props.part.state.status !== "error") return ""
    return props.part.state.error.message.split("\n").find((line) => line.trim() && !/^Exit code/.test(line)) ?? ""
  })
  const word = createMemo(() => look.state(state()))
  const quiet = createMemo(() => state() === "denied" || state() === "stopped")
  const config = useConfig().data
  // The one step that runs breathes, a second lit and a second quiet; a finished one stands still.
  const markColor = () => {
    if (state() === "failed") return look.red
    if (state() !== "running") return look.muted
    return (config.animations ?? true) && Math.floor(now() / 1000) % 2 ? look.muted : look.work
  }

  return (
    <box flexShrink={0} backgroundColor={look.card} paddingLeft={1} paddingRight={1}>
      <box
        flexDirection="row"
        gap={1}
        onMouseUp={() => {
          if (renderer.getSelection()?.getSelectedText()) return
          if (props.children) setToggled(!open())
        }}
      >
        <text flexShrink={0} fg={look.muted}>
          {open() && props.children ? "▾" : "▸"}
        </text>
        <text flexShrink={0} fg={markColor()}>
          {stepMark(props.part.name, props.input)}
        </text>
        <text
          flexShrink={0}
          maxWidth="60%"
          wrapMode="none"
          truncate
          fg={quiet() ? look.muted : look.ink}
          attributes={TextAttributes.BOLD}
        >
          {words().title}
        </text>
        <text flexGrow={1} flexShrink={1} minWidth={0} wrapMode="none" truncate fg={look.muted}>
          {words().summary}
          <Show when={reason()}>
            <span style={{ fg: look.red }}>
              {words().summary ? " · " : ""}
              {reason()}
            </span>
          </Show>
        </text>
        <text flexShrink={0} wrapMode="none" fg={word().fg} attributes={TextAttributes.BOLD}>
          <span style={{ fg: word().dot }}>● </span>
          {word().word}
        </text>
        <Show when={time()}>
          <text flexShrink={0} wrapMode="none" fg={look.muted}>
            {time()}
          </text>
        </Show>
      </box>
      <Show when={open() && props.children}>
        <box paddingBottom={1}>{props.children}</box>
      </Show>
    </box>
  )
}
