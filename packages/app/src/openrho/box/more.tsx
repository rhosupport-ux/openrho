import { Show } from "solid-js"
import { Menu } from "@openrho/ui/menu"
import { useCommand } from "@/shell/commands/command"
import { openGuard } from "../guard/sign"
import { useT } from "../use-t"
import { ReadAloudItems } from "./read-aloud"

/** The end of the box's + menu: what a chat can also do, which only a typed command or a shortcut did before. */
export function BoxMore(props: { onBegin: (name: string) => void }) {
  const t = useT()
  const command = useCommand()

  return (
    <>
      <Menu.Separator />
      <Menu.Item onSelect={() => props.onBegin("goal")}>{t("openrho.box.goal")}</Menu.Item>
      <Show when={command.options.some((item) => item.id === "btw.ask" && !item.disabled)}>
        <Menu.Item onSelect={() => props.onBegin("btw")}>{t("openrho.box.aside")}</Menu.Item>
      </Show>
      <ReadAloudItems />
      <Menu.Item onSelect={openGuard}>{t("openrho.guard.title")}</Menu.Item>
    </>
  )
}
