import { createResource, createSignal, onCleanup, Show } from "solid-js"
import { arrived } from "@/openrho/arrived"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServer } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useWorkspaceLocation } from "@/workspaces/location"
import { showToast } from "@/shell/notifications/toast"
import { formatServerError } from "@/runtime/server/errors"
import "./openrho.css"

/**
 * One line while a settings file cannot be read: where it is and the line of its first mistake. OpenRho starts
 * without that file and the readable files still apply. The notice goes when the file is good again.
 */
export function SettingsProblemNotice() {
  const language = useLanguage()
  const platform = usePlatform()
  const sdk = useServerSDK()
  const server = useServer()
  const workspace = useWorkspaceLocation()
  const [revision, setRevision] = createSignal(0)

  // Asked again whenever the engine reloads its settings, so a fixed file takes the notice away by itself.
  const [problems] = createResource(
    () => ({ directory: workspace().directory, revision: revision() }),
    (input) =>
      sdk.api.experimental.config
        .problems({ location: { directory: input.directory } })
        // An older engine on another computer does not know the question.
        .catch(() => []),
  )

  onCleanup(
    server.ctx.sdk.event.on("config.updated", (event) => {
      if (event.location && event.location.directory !== workspace().directory) return
      setRevision((value) => value + 1)
    }),
  )

  // The first is the most specific file that applies here, so fixing it reveals the next one if any.
  const problem = () => arrived(problems)?.[0]

  const open = () => {
    const path = problem()?.path

    if (!path) return

    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- the desktop rejects with an opaque value
    void platform.openPath?.(path).catch((error: unknown) =>
      showToast({
        title: language.t("common.requestFailed"),
        description: formatServerError(error, language.t),
      }),
    )
  }

  return (
    <Show when={problem()}>
      {(found) => (
        <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-settings-problem" role="status">
          <span class="rb-grow">
            {language.t("openrho.settings.mistake", { line: found().line, path: found().path })}
          </span>
          <Show when={server.isLocal && platform.openPath}>
            <button type="button" class="rb-btn rb-small" onClick={open}>
              {language.t("openrho.settings.openFile")}
            </button>
          </Show>
        </div>
      )}
    </Show>
  )
}
