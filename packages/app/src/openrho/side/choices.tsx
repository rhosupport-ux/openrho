import { createMemo, For, Show } from "solid-js"
import type { SessionPanelMenuItem } from "@openrho/plugin/gui"
import { Icon } from "@openrho/ui/icon"
import { Keybind } from "@openrho/ui/keybind"
import { same } from "@/runtime/persistence/equality"
import type { SessionPanelMenuEntry } from "@/runtime/plugin/panel-menu"
import { useCommand } from "@/shell/commands/command"
import { useT } from "../use-t"
import "./side.css"

// What each choice is called and what it is for, in our words. A plugin the person added keeps its own.
const OURS = {
  "browser:open": { title: "openrho.side.browser", words: "openrho.side.browser.words", at: 0 },
  "git:open": { title: "openrho.side.git", words: "openrho.side.git.words", at: 1 },
  "review:open": { title: "openrho.side.review", words: "openrho.side.review.words", at: 2 },
  "terminal:new": { title: "openrho.side.terminal", words: "openrho.side.terminal.words", at: 3 },
  "file:open": { title: "openrho.side.files", words: "openrho.side.files.words", at: 4 },
} as const

const OURS_BY_KEY = new Map(Object.entries(OURS))

const ours = (key: string) => OURS_BY_KEY.get(key)

/** What an empty side panel offers: Browser, Git, Review, Terminal, Files, then what plugins add. */
export function SideChoices(props: { items: readonly SessionPanelMenuEntry[]; onChoose: (key: string) => void }) {
  const keys = createMemo(
    () =>
      props.items
        .map((entry) => entry.key)
        .toSorted((a, b) => (ours(a)?.at ?? OURS_COUNT) - (ours(b)?.at ?? OURS_COUNT)),
    [],
    { equals: same },
  )

  const byKey = createMemo(() => new Map(props.items.map((entry) => [entry.key, entry.item])))

  return (
    <div data-scrollable class="or-side-choices">
      <div>
        <For each={keys()}>
          {(key) => (
            <Show when={byKey().get(key)}>
              {(item) => <Choice name={key} item={item()} onChoose={() => props.onChoose(key)} />}
            </Show>
          )}
        </For>
      </div>
    </div>
  )
}

const OURS_COUNT = Object.keys(OURS).length

function Choice(props: { name: string; item: SessionPanelMenuItem; onChoose: () => void }) {
  const t = useT()
  const command = useCommand()
  const keys = createMemo(() => (props.item.keybind ? command.keybindParts(props.item.keybind) : []))
  const known = () => ours(props.name)

  return (
    <button
      type="button"
      data-choice={props.name}
      onClick={() => {
        props.onChoose()
        props.item.run()
      }}
    >
      <Show when={props.item.icon}>{(icon) => <Icon name={icon()} />}</Show>
      <b>{known() ? t(known()!.title) : props.item.title}</b>
      <small>{props.item.description ?? (known() ? t(known()!.words) : "")}</small>
      <Show when={keys().length > 0}>
        <Keybind keys={keys()} variant="neutral" />
      </Show>
    </button>
  )
}
