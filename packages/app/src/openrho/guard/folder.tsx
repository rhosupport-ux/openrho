import { arrived } from "@/openrho/arrived"
import { createEffect, createResource, createSignal, For, on, onCleanup, Show, type Accessor } from "solid-js"
import { Portal } from "solid-js/web"
import type { ServerSDK } from "@/runtime/server/client"
import { showToast } from "@/shell/notifications/toast"
import { Button, Sheet } from "../kit"
import { useT } from "../use-t"
import { lastName } from "./words"
import "./guard.css"

/** The folders whose own settings start something, as the engine met them since it started. */
export function useFolders(sdk: Accessor<ServerSDK>) {
  const [folders, actions] = createResource(sdk, (server) => server.api.guard.folders().catch(() => []))
  createEffect(on(sdk, (server) => onCleanup(server.event.on("guard.updated", () => void actions.refetch()))))

  const answer = (folder: { folder: string; mark: string }, yes: boolean) =>
    sdk()
      .api.guard.folder({ folder: folder.folder, mark: folder.mark, yes })
      .finally(() => void actions.refetch())

  return { list: () => arrived(folders) ?? [], answer }
}

/**
 * Asked when a folder is opened whose own settings would start a program or decide where something is sent. Until a
 * person says yes none of it has happened, and the chat works without it.
 */
export function GuardFolder(props: { sdk: ServerSDK; directory?: string }) {
  const t = useT()
  const folders = useFolders(() => props.sdk)
  const [busy, setBusy] = createSignal(false)
  const asked = () => folders.list().find((item) => item.folder === props.directory && item.state === "waits")

  const say = (yes: boolean) => {
    const folder = asked()

    if (!folder) return
    setBusy(true)
    void folders
      .answer(folder, yes)
      .catch(() => showToast({ variant: "error", title: t("openrho.guard.failed") }))
      .finally(() => setBusy(false))
  }

  return (
    <Show when={asked()?.mark} keyed>
      <Portal>
        <div class="rb-app or-guard-over">
          <Sheet wide guard title={t("openrho.guard.folder.title")} onClose={() => say(false)}>
            <div class="or-guard-folder" data-component="openrho-guard-folder">
              <p>{t("openrho.guard.folder.text", { name: lastName(props.directory ?? "") })}</p>
              <dl class="or-guard-rows">
                <For each={asked()?.items ?? []}>
                  {(item) => (
                    <>
                      <dt>{t(`openrho.guard.folder.${item.kind}`)}</dt>
                      <dd>
                        <code>{item.text && item.text !== item.name ? `${item.name}: ${item.text}` : item.name}</code>
                      </dd>
                    </>
                  )}
                </For>
              </dl>
              <p class="or-guard-note">{t("openrho.guard.folder.later")}</p>
              <div class="or-row">
                <Button kind="primary" busy={busy()} onClick={() => say(false)}>
                  {t("openrho.guard.folder.no")}
                </Button>
                <Button busy={busy()} onClick={() => say(true)}>
                  {t("openrho.guard.folder.yes")}
                </Button>
              </div>
            </div>
          </Sheet>
        </div>
      </Portal>
    </Show>
  )
}
