import { For, Show } from "solid-js"
import type { RGBA } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { useTheme } from "../context/theme"

// The terminal wordmark uses cells, so it remains legible in any terminal font.
const wordmark = [
  "      █          ",
  "█▄▀▀  █▄▀▀▄ ▄▀▀▀▄",
  "█     █   █ █   █",
  "▀     ▀   ▀  ▀▀▀ ",
]

export function Logo() {
  const theme = useTheme()
  const dimensions = useTerminalDimensions()
  return (
    <box alignItems="center">
      <ShowWordmark compact={dimensions().height < 18 || dimensions().width < 24} color={theme.hue.neutral[100]} />
    </box>
  )
}

function ShowWordmark(props: { compact: boolean; color: RGBA }) {
  return (
    <Show when={!props.compact} fallback={<text fg={props.color}>rho</text>}>
      <For each={wordmark}>{(line) => <text fg={props.color}>{line}</text>}</For>
    </Show>
  )
}
