import { createEffect, createMemo, onCleanup, Show, type JSX } from "solid-js"
import { Dynamic } from "solid-js/web"
import { stateSwap } from "./motion-bind"
import "./motion/motion.css"
import { createDisclosure } from "@opencode/session-ui/disclosure"
import { GenericTool, ToolRegistry, type ToolProps } from "@opencode/session-ui/message-part"
import { useLanguage } from "@/runtime/i18n/language"
import { useOpenRhoFrame } from "./frame"
import { STATE_KEY, toolCard, toolView } from "./model"
import chrome from "../../vendor/rhobear-design/icons/chrome.png"
import core from "../../vendor/rhobear-design/icons/core.png"
import files from "../../vendor/rhobear-design/icons/files.png"
import forge from "../../vendor/rhobear-design/icons/forge.png"
import imagine from "../../vendor/rhobear-design/icons/imagine.png"
import rho from "../../vendor/rhobear-design/icons/rho.png"
import search from "../../vendor/rhobear-design/icons/search.png"
import shell from "../../vendor/rhobear-design/icons/shell.png"

const ICONS: Record<string, string> = { chrome, core, files, forge, imagine, rho, search, shell }

const status = (value: string | undefined) =>
  value === "completed" ? "completed" : value === "error" ? "error" : value === "streaming" ? "streaming" : "running"

/** One step as the mockup's card: its picture, what it is, what it did, its state; opened, what came back. */
function Card(props: {
  name: string
  input: Record<string, unknown>
  status: string | undefined
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  children?: JSX.Element
}) {
  const language = useLanguage()
  const card = createMemo(() => toolCard({ name: props.name, input: props.input, status: status(props.status) }))

  // Open or closed is the timeline's, as for OpenCode's own rows: a shell notice can open the step, and the choice
  // outlives the row when the virtual timeline lets it go.
  const disclosure = createDisclosure({
    open: () => props.open,
    defaultOpen: () => props.defaultOpen ?? false,
    onOpenChange: (open) => props.onOpenChange?.(open),
  })

  const title = () => {
    const value = card().title

    return "key" in value ? language.t(value.key as Parameters<typeof language.t>[0]) : value.text
  }

  const stateText = () => language.t(STATE_KEY[card().state] as Parameters<typeof language.t>[0])
  let stateLabel!: HTMLSpanElement
  let swap: ReturnType<typeof stateSwap> | undefined
  createEffect(() => {
    swap ??= stateSwap(stateLabel)
    // the settings model writes data-motion from the app setting (or the system when set to follow it)
    swap.set(stateText(), document.documentElement.dataset.motion === "reduce")
  })
  onCleanup(() => swap?.cancel())

  return (
    <details class="rb-tool" data-component="openrho-tool" open={disclosure.open()}>
      <summary
        onClick={(event) => {
          event.preventDefault()
          disclosure.toggle()
        }}
      >
        <img src={ICONS[card().icon] ?? core} alt="" class="rb-ic" />
        <span class="rb-tool-copy">
          <strong>{title()}</strong>
          <Show when={card().summary}>
            <small>{card().summary}</small>
          </Show>
        </span>
        <span class="rb-chat-state" data-state={card().state}>
          {/* the animated words are decoration; assistive tech reads the current state from the hidden text */}
          <span aria-hidden="true" ref={stateLabel} />
          <span class="sr-only">{stateText()}</span>
        </span>
      </summary>
      {/* What came back is OpenCode's own view of the step, made only once the card is opened. */}
      <Show when={disclosure.open()}>
        <div class="rb-tool-detail">{props.children}</div>
      </Show>
    </details>
  )
}

/**
 * OpenRho draws a tool call as a card (builds-2): the card is the summary, and opened it shows OpenCode's renderer for
 * the call, so the whole output, error and diff stay one click away. Outside OpenRho's frame, for the tools that ask
 * the person something, and for a code-mode script (its calls, output, runtime error and code), OpenCode's renderer
 * draws it as before.
 */
export function OpenRhoToolCard(props: ToolProps) {
  const openrho = useOpenRhoFrame()
  const view = () => toolView(openrho(), props.tool)
  const renderer = () => ToolRegistry.render(props.tool) ?? GenericTool

  return (
    <Show when={view() === "card"} fallback={<Dynamic component={renderer()} {...props} />}>
      <Card
        name={props.tool}
        input={props.input}
        status={props.status}
        open={props.open}
        defaultOpen={props.defaultOpen}
        onOpenChange={props.onOpenChange}
      >
        {/* Opened with the card; the card alone tells the timeline whether the step is open. */}
        <Dynamic component={renderer()} {...props} forceOpen onOpenChange={undefined} />
      </Card>
    </Show>
  )
}

ToolRegistry.card(OpenRhoToolCard)
