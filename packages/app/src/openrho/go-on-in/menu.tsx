import { Menu } from "@openrho/ui/menu"
import { createResource, For, Show } from "solid-js"
import { arrived } from "@/openrho/arrived"
import { useT } from "@/openrho/use-t"
import { useTabs } from "@/shell/tabs/tabs"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { goOnApi } from "./api"
import { useGoOnStart } from "./start"

/** "Go on in…" and the programs found on the computer this chat runs on. */
export function GoOnMenuItems(props: { entry: InboxEntry }) {
  const t = useT()
  const start = useGoOnStart()
  const tabs = useTabs()

  const show = () => tabs.select(tabs.addSessionTab({ server: props.entry.server, sessionId: props.entry.session.id }))

  const [found] = createResource(
    () => props.entry.server,
    () => props.entry.ctx.sdk.api.experimental.harness.programs(),
  )

  const programs = () => arrived(found)?.programs

  return (
    <Menu.Group>
      <Menu.GroupLabel>{t("openrho.goOn.title")}</Menu.GroupLabel>
      <Show
        when={programs()}
        fallback={
          <Menu.Item disabled>
            {t(found.state === "errored" ? "openrho.goOn.failed.short" : "openrho.goOn.looking")}
          </Menu.Item>
        }
      >
        <Show when={programs()!.length} fallback={<Menu.Item disabled>{t("openrho.goOn.none")}</Menu.Item>}>
          <For each={programs()}>
            {(program) => (
              <Menu.Item
                onSelect={() =>
                  start({
                    program,
                    sessionID: props.entry.session.id,
                    cwd: props.entry.session.location.directory,
                    api: goOnApi(props.entry.ctx, props.entry.session.id, show),
                  })
                }
              >
                {program.name}
              </Menu.Item>
            )}
          </For>
        </Show>
      </Show>
    </Menu.Group>
  )
}
