import { createMemo, createSignal, onCleanup, Show } from "solid-js"
import { TextAttributes } from "@opentui/core"
import type { SessionMessageAssistantTool } from "@openrho/client"
import { useData } from "../../context/data"
import { useRhoLook } from "../rho-look"
import { actionDuration, actionWords } from "../../routes/session/action-words"
import { canonicalToolName } from "../../util/tool-display"
import { stepMark } from "../../routes/session/step-mark"

// What the agent is doing right now, above the box you type in, with Stop: "$ Running npm test   12 s  Stop esc".
export function LiveRow(props: { sessionID: string; armed: boolean; onStop: () => void }) {
  const data = useData()
  const look = useRhoLook()
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))

  const messages = createMemo(() => data.session.message.list(props.sessionID) ?? [])
  const running = createMemo(() =>
    messages()
      .flatMap((message) => (message.type === "assistant" ? message.content : []))
      .findLast(
        (part): part is SessionMessageAssistantTool =>
          part.type === "tool" && (part.state.status === "running" || part.state.status === "streaming"),
      ),
  )
  const turnStart = createMemo(() => messages().findLast((message) => message.type === "user")?.time.created)
  const label = createMemo(() => {
    const part = running()
    if (!part) return "Thinking"
    const input = typeof part.state.input === "string" ? {} : part.state.input
    const command = typeof input.command === "string" ? input.command : undefined
    if (canonicalToolName(part.name) === "shell" && command) return `Running ${command}`
    return actionWords({ name: part.name, input, metadata: {}, state: "running" }).title
  })
  const mark = createMemo(() => {
    const part = running()
    if (!part) return "…"
    return stepMark(part.name, typeof part.state.input === "string" ? {} : part.state.input)
  })
  const time = createMemo(() => {
    const part = running()
    const start = part ? (part.time.ran ?? part.time.created) : turnStart()
    if (start === undefined) return ""
    const elapsed = now() - start
    // A clock that disagrees with the server's (or a turn with no real start) would read as days; show no time then.
    return elapsed < 0 || elapsed > 86_400_000 ? "" : actionDuration(elapsed)
  })

  return (
    <box flexDirection="row" gap={1} flexShrink={0} paddingBottom={1}>
      <text flexGrow={1} flexShrink={1} minWidth={0} wrapMode="none" truncate fg={look.ink}>
        <span style={{ fg: look.work }}>{mark()} </span>
        <Show when={running()} fallback={<span style={{ bold: true }}>{label()}</span>}>
          <span style={{ bold: true }}>Running</span> {label().replace(/^Running /, "")}
        </Show>
      </text>
      <Show when={time()}>
        <text flexShrink={0} fg={look.muted}>
          {time()}
        </text>
      </Show>
      <box flexShrink={0} paddingLeft={1} paddingRight={1} backgroundColor={look.press} onMouseUp={props.onStop}>
        <text fg={look.red} attributes={TextAttributes.BOLD}>
          Stop{" "}
          <span style={{ fg: look.muted, bold: false }}>{props.armed ? "esc again" : "esc"}</span>
        </text>
      </box>
    </box>
  )
}
