import { For, Show } from "solid-js"
import { Menu } from "@openrho/ui/menu"
import { useCommand } from "@/shell/commands/command"
import { useT } from "./use-t"

/** A menu's lines for commands that otherwise only a shortcut or a typed word reaches. One that can not run now stands grey. */
export function CommandItems(props: { of: readonly { readonly id: string; readonly words?: string }[] }) {
  const t = useT()
  const command = useCommand()

  return (
    <For each={props.of}>
      {(item) => (
        <Show when={command.options.find((option) => option.id === item.id)}>
          {(option) => (
            <Menu.Item disabled={option().disabled} onSelect={() => command.trigger(item.id)}>
              {item.words ? t(item.words) : option().title}
            </Menu.Item>
          )}
        </Show>
      )}
    </For>
  )
}
