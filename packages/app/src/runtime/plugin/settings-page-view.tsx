import { For } from "solid-js"
import { SettingsPanel } from "@/settings/navigation"
import { useSettingsSurface } from "@/settings/surface"
import { Contribution } from "./render"
import { createSettingsPages } from "./settings-pages"

/** One settings panel per plugin page; the tab value is the SettingsPage id. */
export function PluginSettingsPages() {
  const surface = useSettingsSurface()

  return (
    <For each={surface.plugins.pages()}>
      {(item) => (
        <SettingsPanel value={item.value.id}>
          <Contribution plugin={item.plugin}>
            {() =>
              item.value.render({
                get target() {
                  const view = surface.view()

                  return view.tab === item.value.id ? view.target : undefined
                },
              })
            }
          </Contribution>
        </SettingsPanel>
      )}
    </For>
  )
}

/** One plugin's page outside Settings, in a place of its own; `target` says which part of it. */
export function PluginSettingsPage(props: { id: string; target?: string }) {
  const pages = createSettingsPages()

  return (
    <For each={pages.pages().filter((item) => item.value.id === props.id)}>
      {(item) => <Contribution plugin={item.plugin}>{() => item.value.render({ target: props.target })}</Contribution>}
    </For>
  )
}

/**
 * Plugin sections on a host settings page, in contribution order; with `section`, the plugin rows placed in
 * that host section, rendered where the host lists them.
 */
export function PluginSettingsSections(props: { page: "general" | "servers" | "about"; section?: "general" }) {
  const surface = useSettingsSurface()

  return (
    <For each={surface.plugins.sections(props.page, props.section)}>
      {(item) => (
        <Contribution plugin={item.plugin}>
          {() =>
            item.value.render({
              get target() {
                return surface.view().target
              },
            })
          }
        </Contribution>
      )}
    </For>
  )
}
