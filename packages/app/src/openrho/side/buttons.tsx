import { createEffect, createMemo, createSignal, onCleanup, Show, untrack, type JSX } from "solid-js"
import { Icon } from "@openrho/ui/icon"
import { Keybind } from "@openrho/ui/keybind"
import { Tooltip } from "@openrho/ui/tooltip"
import { usePlatform } from "@/runtime/platform/platform"
import { createSessionPanelMenuEntries } from "@/runtime/plugin/panel-menu"
import type { Region } from "@/runtime/plugin/panels"
import { useCommand } from "@/shell/commands/command"
import { useT } from "../use-t"
import { answerSide, askedSide, type SideDoor } from "./asked"
import "./side.css"

/** How long a chat that was just made may take to have its browser or terminal ready before the press is forgotten. */
const PATIENCE_MS = 20_000

function SideButton(props: {
  door: SideDoor
  label: string
  bind: string
  on?: boolean
  busy?: boolean
  onPress: () => void
  children: JSX.Element
}) {
  const command = useCommand()
  const keys = () => command.keybindParts(props.bind)

  return (
    <Tooltip
      placement="bottom"
      value={
        <>
          {props.label}
          <Show when={keys().length > 0}>
            <Keybind keys={keys()} variant="neutral" />
          </Show>
        </>
      }
    >
      <button
        type="button"
        class="or-side-door"
        data-door={props.door}
        aria-label={props.label}
        aria-pressed={props.on}
        aria-busy={props.busy || undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => props.onPress()}
      >
        {props.children}
      </button>
    </Tooltip>
  )
}

/** The two buttons at the top right of a chat. The panel's stays where it is while the panel is open. */
export function ChatSideButtons(props: {
  sessionID: string
  region: Region
  opened: () => boolean
  /** A chat of the Chat side has neither a browser nor a side panel beside it. */
  chat?: boolean
  /** Opens the page of what the chat holds and cost. */
  onUsage: () => void
}) {
  const t = useT()
  const menu = createSessionPanelMenuEntries()
  const browser = createMemo(() => menu().find((entry) => entry.key === "browser:open"))
  const pages = () => props.region.openFor("browser").filter((id) => props.region.entry(`browser:${id}`))
  const shown = () => props.opened() && !!props.region.active()?.startsWith("browser:") && !props.region.newTab("side")

  // The page that was open last comes back; without one a blank page opens, with the keyboard in its address.
  const openBrowser = () => {
    const last = pages().at(-1)

    if (!last) return browser()?.item.run()
    openTab(`browser:${last}`)
  }

  const openTab = (key: string) => {
    props.region.select(key)

    if (!props.opened()) props.region.toggle()
  }

  // What New Chat's buttons asked of this chat before it was one, and the terminal a program was started in.
  createEffect(() => {
    const id = props.sessionID
    const door = askedSide(id)

    if (!door) return

    if (door === "usage") {
      answerSide(id)
      untrack(props.onUsage)

      return
    }

    if (door === "panel") {
      answerSide(id)

      if (!untrack(props.opened)) untrack(props.region.toggle)

      return
    }

    if (door === "browser" ? browser() : props.region.entry(door)) {
      answerSide(id)
      untrack(() => (door === "browser" ? openBrowser() : openTab(door)))

      return
    }

    const timer = setTimeout(() => answerSide(id), PATIENCE_MS)
    onCleanup(() => clearTimeout(timer))
  })

  return (
    <div class="or-side-doors">
      {/* A wish left on New Chat is still answered above, even where there is no button to show for it. */}
      <Show when={!props.chat}>
        <Show when={browser() || pages().length > 0}>
          <SideButton
            door="browser"
            label={t("openrho.side.browser")}
            bind="browser.open"
            on={shown()}
            onPress={() => (shown() ? props.region.toggle() : openBrowser())}
          >
            <Icon name="globe" />
          </SideButton>
        </Show>
        <div data-slot="session-review-toggle">
          <SideButton
            door="panel"
            label={t("command.review.toggle")}
            bind="review.toggle"
            on={props.opened()}
            onPress={props.region.toggle}
          >
            <Icon name={props.opened() ? "layout-right-full" : "layout-right"} />
          </SideButton>
        </div>
      </Show>
    </div>
  )
}

/** The same two buttons on New Chat, before anything was sent: a press makes the chat, which then opens the door. */
export function NewChatSideButtons(props: { onPress: (door: SideDoor) => Promise<unknown> }) {
  const t = useT()
  const platform = usePlatform()
  const [busy, setBusy] = createSignal<SideDoor>()

  const press = (door: SideDoor) => {
    if (busy()) return
    setBusy(door)
    void props.onPress(door).finally(() => setBusy(undefined))
  }

  return (
    <div class="or-side-doors">
      <Show when={platform.platform === "desktop"}>
        <SideButton
          door="browser"
          label={t("openrho.side.browser")}
          bind="browser.open"
          busy={busy() === "browser"}
          onPress={() => press("browser")}
        >
          <Icon name="globe" />
        </SideButton>
      </Show>
      <SideButton
        door="panel"
        label={t("command.review.toggle")}
        bind="review.toggle"
        busy={busy() === "panel"}
        onPress={() => press("panel")}
      >
        <Icon name="layout-right" />
      </SideButton>
    </div>
  )
}
