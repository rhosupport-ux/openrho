import type { Ask } from "@openrho/schema/next-asks"
import { For } from "solid-js"
import { FirstAsk } from "./first-ask"

/** These asks in place of the fixed ones: a press puts its words in the box, and nothing is sent. */
export function NextAsks(props: { asks: readonly Ask[]; fill: (text: string) => void }) {
  return <For each={props.asks}>{(ask) => <FirstAsk text={ask.label} onAsk={() => props.fill(ask.prompt)} />}</For>
}
