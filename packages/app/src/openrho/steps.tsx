import { createMemo, For, Index, Match, Show, Switch, type JSX } from "solid-js"
import { Icon } from "@openrho/ui/icon"
import {
  AssistantReasoningContent,
  CurrentContextToolGroup,
  ToolRegistry,
  type ContextGroupPart,
  type ContextToolGroupProps,
} from "@openrho/session-ui/message-part"
import { usePlainSteps } from "@openrho/session-ui/context/plain-steps"
import { useLanguage } from "@/runtime/i18n/language"
import { AutomationCard } from "./automation-tool"
import { KeepCard } from "./keep-running/card"
import { ThisComputerCard } from "./this-computer-card"
import { useOpenRhoFrame } from "./frame"
import { StateSymbol } from "./state-symbol"
import { StepSign } from "./step-sign"
import { ToolMark } from "./tool-mark"
import { chatItems, stepsTime, type ChatStep } from "./steps-model"
import { ToolView } from "./tool-view"
import { createDuration, ToolSentence } from "./working-words"

type Thought = Extract<ContextGroupPart, { type: "reasoning" }>

/**
 * What the model did between two answers. While the turn runs every step leaves its own line; after it they fold to
 * "5 steps in 1 min 12 s", under one line for the thoughts. The step in progress and the thought being written are the
 * working line's (`working-line.tsx`), so they join only once they are done. "Results" keeps the steps folded.
 */
function Steps(props: ContextToolGroupProps) {
  const language = useLanguage()
  const duration = createDuration()
  const plain = usePlainSteps()
  const items = createMemo(() => chatItems(props.parts))
  const steps = createMemo(() => items().flatMap((item) => (item.type === "step" ? [item.step] : [])))
  const thoughts = createMemo(() => items().flatMap((item) => (item.type === "thoughts" ? item.thoughts : [])))
  const made = createMemo(() => items().flatMap((item) => (item.type === "automation" ? [item.automation] : [])))
  const keeps = createMemo(() => items().flatMap((item) => (item.type === "keepRunning" ? [item.sessionID] : [])))
  const computers = createMemo(() => items().flatMap((item) => (item.type === "thisComputer" ? [item.made] : [])))
  const folded = () => (!props.live || plain()) && steps().length > 1

  const title = () => {
    const time = props.live ? undefined : stepsTime(steps())
    const count = language.plural("openrho.steps", steps().length)

    return time === undefined || time < 1000
      ? count
      : language.t("openrho.stepsIn", { steps: count, time: duration(time) })
  }

  const resize = (change: () => void) => {
    change()
    props.onSizeChange?.()
  }

  const thought = (list: () => readonly Thought[]) => (
    <AssistantReasoningContent
      id={list()[0].id}
      content={list()[0]}
      more={list()
        .slice(1)
        .map((content) => ({ id: content.id, content }))}
      streaming={false}
      model={list()[0].model}
      defaultOpen={props.reasoningDefaultOpen}
      open={props.reasoningOpen?.(list()[0].id)}
      onOpenChange={(open) => props.onReasoningOpenChange?.(list()[0].id, open)}
      onContentRendered={props.onSizeChange}
    />
  )

  const line = (step: () => ChatStep) => (
    <Step
      step={step()}
      open={props.toolOpen?.(step().tool.id) ?? false}
      onOpenChange={(open) => resize(() => props.onToolOpenChange?.(step().tool.id, open))}
      onSizeChange={props.onSizeChange}
    />
  )

  const list = (withThoughts: boolean) => (
    <Index each={items()}>
      {(item) => (
        <Switch>
          <Match when={withThoughts && item().type === "thoughts" && (item() as { thoughts: Thought[] }).thoughts}>
            {(value) => thought(value)}
          </Match>
          <Match when={item().type === "step" && (item() as { step: ChatStep }).step}>{(value) => line(value)}</Match>
          <Match when={item().type === "other" && (item() as { render: () => JSX.Element }).render}>
            {(render) => <div data-slot="openrho-step-other">{render()()}</div>}
          </Match>
        </Switch>
      )}
    </Index>
  )

  return (
    <div data-component="openrho-steps" data-timeline-part-ids={props.parts.map((part) => part.id).join(",")}>
      <Show when={folded()} fallback={list(true)}>
        <Show when={thoughts().length > 0 && thoughts()}>{(value) => thought(value)}</Show>
        <button
          type="button"
          data-slot="openrho-steps-fold"
          aria-expanded={props.open}
          onClick={() => resize(() => props.onOpenChange(!props.open))}
        >
          {title()}
          <Icon name="chevron-down" size="small" />
        </button>
        <Show when={props.open}>
          <div data-slot="openrho-steps-list">{list(false)}</div>
        </Show>
      </Show>
      <For each={made()}>{(automation) => <AutomationCard automation={automation} />}</For>
      <For each={keeps()}>{(sessionID) => <KeepCard sessionID={sessionID} />}</For>
      <For each={computers()}>{(computer) => <ThisComputerCard made={computer} />}</For>
    </div>
  )
}

/**
 * One finished step: what it did, as its sign and its words, and to what. One that did not get through has the broken
 * pencil beside the reason. A command's exit code alone says no such thing: `grep` ends with 1 for nothing found.
 * Opened, everything that came back.
 */
function Step(props: {
  step: ChatStep
  open: boolean
  onOpenChange: (open: boolean) => void
  onSizeChange?: () => void
}) {
  const language = useLanguage()
  const duration = createDuration()
  const tool = () => props.step.tool

  const aside = () => {
    if (props.step.outcome === "failed") return language.t("openrho.step.failed")

    if (props.step.outcome === "refused") return language.t("openrho.step.refused")

    if (props.step.outcome === "stopped") return language.t("openrho.step.stopped")

    if (props.step.outcome === "late") return language.t("openrho.step.late")

    if (props.step.code !== undefined) return language.t("openrho.step.code", { code: props.step.code })

    return [
      props.step.lines === undefined
        ? undefined
        : language.plural("openrho.lines", props.step.lines, {
            shown: new Intl.NumberFormat(language.intl()).format(props.step.lines),
          }),
      props.step.time === undefined || props.step.time < 1000 ? undefined : duration(props.step.time),
    ]
      .filter(Boolean)
      .join(", ")
  }

  return (
    <details
      data-component="openrho-tool"
      data-timeline-part-id={tool().id}
      data-outcome={props.step.outcome}
      open={props.open}
    >
      <summary
        onClick={(event) => {
          event.preventDefault()
          props.onOpenChange(!props.open)
        }}
      >
        <StepSign step={props.step.words.verb} />
        <Show when={props.step.words.mark}>{(mark) => <ToolMark mark={mark()} />}</Show>
        <span data-slot="openrho-step-words">
          <ToolSentence tense={props.step.outcome === "refused" ? "not" : "did"} words={props.step.words} />
        </span>
        <Show when={aside()}>
          {(value) => (
            <small>
              <Show when={props.step.outcome === "failed"}>
                <StateSymbol state="broke-off" />
              </Show>
              {value()}
            </small>
          )}
        </Show>
      </summary>
      <Show when={props.open}>
        <div data-slot="openrho-step-detail">
          <ToolView tool={tool()} onSizeChange={props.onSizeChange} />
          <Show when={props.step.script}>
            {(script) => <ToolView tool={script()} onSizeChange={props.onSizeChange} />}
          </Show>
        </div>
      </Show>
    </details>
  )
}

function OpenRhoSteps(props: ContextToolGroupProps) {
  const openrho = useOpenRhoFrame()

  return (
    <Show when={openrho()} fallback={<CurrentContextToolGroup {...props} />}>
      <Steps {...props} />
    </Show>
  )
}

ToolRegistry.group(OpenRhoSteps)
