import type { ModelRef, SessionMessageAssistantReasoning } from "@openrho/client/promise"
import { TextShimmer } from "@openrho/ui/text-shimmer"
import { Index, Show } from "solid-js"
import { BasicTool } from "../../components/basic-tool"
import { PacedMarkdown } from "../../message/message-content"
import { createThoughtTitle, ThoughtFooter } from "../../message/thought"

export type ThoughtPart = SessionMessageAssistantReasoning & { id: string; streaming?: boolean }

/**
 * Thoughts one after another read like one row of activity: Thought, then how long they took together. Opening it
 * shows each thought in turn.
 */
export function ThoughtRow(props: {
  parts: ThoughtPart[]
  streaming: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  onContentRendered?: () => void
  model?: ModelRef
}) {
  const label = createThoughtTitle(
    () => props.parts,
    () => props.streaming,
  )

  return (
    // Each thought's body carries its own ID, so quotes and anchors resolve to that body rather than the header.
    <div data-component="reasoning-part" data-timeline-part-ids={props.parts.map((part) => part.id).join(",")}>
      <BasicTool
        icon="mcp"
        status={props.streaming ? "running" : "completed"}
        compact
        hasContent
        allowOpenWhilePending
        hideDetails={props.streaming && props.parts.every((part) => !part.text.trim())}
        open={props.open}
        defaultOpen={props.defaultOpen}
        onOpenChange={(value) => {
          props.onOpenChange?.(value)
          props.onContentRendered?.()
        }}
        trigger={
          <div data-component="context-tool-group-trigger">
            <span data-slot="context-tool-group-title" data-activity="">
              <span data-slot="context-tool-group-verb">
                <TextShimmer
                  text={label.title()}
                  active={props.streaming}
                />
              </span>
              <Show when={label.elapsed()}>
                {(value) => <span data-slot="context-tool-group-elapsed">{value()}</span>}
              </Show>
            </span>
          </div>
        }
      >
        <div data-slot="reasoning-part-run">
          <Index each={props.parts}>
            {(part) => (
              <Show when={part().text.trim() || part().streaming}>
                <div data-timeline-part-id={part().id}>
                  <PacedMarkdown text={part().text} cacheKey={part().id} streaming={part().streaming ?? false} />
                </div>
              </Show>
            )}
          </Index>
        </div>
        <ThoughtFooter thoughts={props.parts} streaming={props.streaming} model={props.model} />
      </BasicTool>
    </div>
  )
}
