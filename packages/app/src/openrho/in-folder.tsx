import { createMemo, Show, type ParentProps } from "solid-js"
import { ModelsProvider } from "@/providers/models/models"
import { LocationProvider } from "@/workspaces/location"
import { Loading } from "./kit"
import { useFolder } from "./use-folder"

/** A place outside any chat that needs what a chat's folder decides: its models, its settings and its agents. */
export function InFolder(props: ParentProps) {
  const directory = createMemo(useFolder())

  return (
    <Show when={directory()} fallback={<Loading rows={3} />}>
      {(at) => (
        <ModelsProvider directory={at()}>
          <LocationProvider directory={at()}>{props.children}</LocationProvider>
        </ModelsProvider>
      )}
    </Show>
  )
}
