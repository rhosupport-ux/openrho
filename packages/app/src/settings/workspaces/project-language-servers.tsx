import { Icon } from "@openrho/ui/icon"
import { createMemo, For, onCleanup, Show } from "solid-js"
import { Loading } from "@/openrho/kit"
import { useLanguage } from "@/runtime/i18n/language"
import { useServerSDK } from "@/runtime/server/client"
import { createExtensionLoad, ExtensionLoadFailed } from "@/settings/extension-load"
import { SettingsList } from "@/settings/list"
import { useWorkspaceLocation } from "@/workspaces/location"
import { ProjectFolderMissing } from "./project-folder-missing"
import { configuredLanguageServers } from "./project-lsp"
import "./project.css"

/** The language servers this project's own settings name. */
export function ProjectLanguageServers() {
  const language = useLanguage()
  const server = useServerSDK()
  const location = useWorkspaceLocation()

  const config = createExtensionLoad({
    key: () => location().directory,
    task: (directory, signal) => server.api.config.get({ location: { directory } }, { signal }),
  })

  const view = config.view

  const configured = createMemo(() => {
    const current = view()

    return configuredLanguageServers(current.status === "ready" ? current.value : [])
  })

  const empty = () => view().status === "ready" && configured().servers.length === 0
  onCleanup(
    server.event.on("config.updated", (event) => {
      if (event.location && event.location.directory !== location().directory) return
      config.invalidate()
    }),
  )

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <h2 class="settings-tab-title">{language.t("openrho.project.languages")}</h2>
        </div>
      </div>
      <div class="settings-tab-body">
        <ProjectFolderMissing />
        <div class="project-settings-extension-section">
          <div class="project-settings-extension-section-header">
            <div class="project-settings-extension-section-copy">
              <span>
                {language.t(
                  empty()
                    ? configured().disabled
                      ? "project.settings.extensions.lsp.disabled.title"
                      : "project.settings.extensions.lsp.empty.title"
                    : "project.settings.extensions.lsp.configured",
                )}
              </span>
              <Show when={empty()}>
                <span class="project-settings-extension-empty-description">
                  {language.t(
                    configured().disabled
                      ? "project.settings.extensions.lsp.disabled.description"
                      : "project.settings.extensions.lsp.empty.description",
                  )}
                </span>
              </Show>
            </div>
            <span>{language.t("project.settings.extensions.lsp.description")}</span>
          </div>
          <Show
            when={view().status !== "loading"}
            fallback={<Loading rows={3} label={language.t("common.loading")} />}
          >
            <Show
              when={view().status !== "error"}
              fallback={
                <ExtensionLoadFailed
                  message={language.t("project.settings.extensions.lsp.loadFailed")}
                  retry={language.t("project.settings.extensions.lsp.retry")}
                  onRetry={config.retry}
                />
              }
            >
              <Show when={configured().servers.length > 0}>
                <SettingsList variant="catalog">
                  <For each={configured().servers}>
                    {(item) => (
                      <div class="settings-extension-row project-settings-extension-row">
                        <div class="settings-extension-lead">
                          <Icon name="code" class="project-settings-extension-row-icon" />
                          <div class="project-settings-extension-row-copy">
                            <span class="project-settings-extension-row-title">
                              <span class="project-settings-extension-row-name settings-extension-name">
                                {item.name}
                              </span>
                            </span>
                            <Show when={item.extensions.length}>
                              <span class="project-settings-extension-row-description">
                                <bdi dir="ltr">{item.extensions.join(", ")}</bdi>
                              </span>
                            </Show>
                          </div>
                        </div>
                        <span class="project-settings-extension-row-status">
                          {language.t(
                            item.disabled
                              ? "project.settings.extensions.lsp.status.disabled"
                              : "project.settings.extensions.lsp.status.enabled",
                          )}
                        </span>
                      </div>
                    )}
                  </For>
                </SettingsList>
              </Show>
            </Show>
          </Show>
        </div>
      </div>
    </>
  )
}
