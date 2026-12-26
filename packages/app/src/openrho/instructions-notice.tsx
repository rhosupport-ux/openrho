import { arrived } from "@/openrho/arrived"
import { createResource, createSignal, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { instructionsShare } from "./instructions-share"
import { showToast } from "@/shell/notifications/toast"
import { useWorkspaceLocation } from "@/workspaces/location"
import "./openrho.css"

/**
 * Over the box while the person's instruction files cannot be read: the chat goes on without them, and says so. Also
 * when they are too long for the model that was picked.
 */
export function InstructionsNotice(props: { sessionID?: string; model?: { name: string; context: number } }) {
  const language = useLanguage()
  const server = useServerSDK()
  const data = useData()
  const workspace = useWorkspaceLocation()
  const [trying, setTrying] = createSignal(false)
  const [still, setStill] = createSignal(false)
  const location = () => ({ directory: workspace().directory })

  // Asked again as each run starts and ends: the engine reads them again by itself then.
  const [files, { mutate }] = createResource(
    () => ({ location: location(), status: props.sessionID && data.session.status(props.sessionID) }),
    (input) =>
      server.api.experimental.location
        .instructions({ location: input.location })
        // An older engine on another computer does not know the question.
        .catch(() => ({ readable: true, length: undefined })),
  )

  const retry = async () => {
    setTrying(true)

    const result = await server.api.experimental.location
      .instructionsRetry({ location: location() })
      .catch(() => undefined)

    setTrying(false)
    setStill(!result?.readable)

    if (!result?.readable) return
    mutate({ readable: true, length: undefined })
    showToast({
      variant: "success",
      title: language.t("openrho.instructions.back"),
      description: language.t("openrho.instructions.back.detail"),
    })
  }

  const share = () => instructionsShare(arrived(files)?.length, props.model?.context)

  return (
    <Show
      when={arrived(files)?.readable === false}
      fallback={
        <Show when={share()}>
          {(percent) => (
            <p class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-instructions-long" role="status">
              {language.t("openrho.instructions.long", { percent: percent(), model: props.model?.name ?? "" })}
            </p>
          )}
        </Show>
      }
    >
      <div class="rb-app rb-card rb-pad openrho-refused" data-component="openrho-instructions" role="status">
        <span class="rb-grow">
          {language.t(still() ? "openrho.instructions.still" : "openrho.instructions.unreadable")}
        </span>
        <button type="button" class="rb-btn rb-small" disabled={trying()} onClick={() => void retry()}>
          {language.t(trying() ? "openrho.instructions.trying" : "openrho.instructions.retry")}
        </button>
      </div>
    </Show>
  )
}
