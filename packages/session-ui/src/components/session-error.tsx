import { createMemo, createSignal, Show, type Component } from "solid-js"
import { Dynamic } from "solid-js/web"
import { Card } from "@opencode/ui/card"
import { Icon } from "@opencode/ui/icon"
import { LinkedText } from "./linked-text"

export function SessionErrorMessage(props: { message: string; links?: boolean }) {
  const content = createMemo(() => {
    // Only a colon before the first URL ends a title, so a scheme or port never splits a URL.
    const url = props.message.search(/https?:\/\//)
    const separator = props.message.slice(0, url === -1 ? undefined : url).indexOf(":")

    if (separator === -1) return { detail: props.message }

    return {
      title: props.message.slice(0, separator + 1),
      detail: props.message.slice(separator + 1),
    }
  })

  return (
    <>
      <Show when={content().title}>{(title) => <strong class="font-[530]">{title()}</strong>}</Show>
      <Show when={props.links} fallback={content().detail}>
        <LinkedText text={content().detail} />
      </Show>
    </>
  )
}

// An app's own look can draw a turn's error; its card falls back to SessionErrorCard where it doesn't apply.
const [card, setCard] = createSignal<Component<{ message: string }>>()

export function setSessionErrorCard(render: Component<{ message: string }> | undefined) {
  setCard(() => render)
}

/** What draws a turn's error: the app's card when it set one, else SessionErrorCard. */
export const sessionErrorComponent = () => card() ?? SessionErrorCard

export function SessionError(props: { message: string }) {
  return <Dynamic component={sessionErrorComponent()} message={props.message} />
}

export function SessionErrorCard(props: { message: string }) {
  return (
    <Card variant="error" class="error-card" data-kind="session-error-card">
      <div class="flex w-full min-w-0 items-start gap-2">
        <Icon name="outline-hexagonal-warning" class="shrink-0 text-v2-state-fg-danger" />
        <div class="min-w-0">
          <SessionErrorMessage message={props.message} links />
        </div>
      </div>
    </Card>
  )
}
