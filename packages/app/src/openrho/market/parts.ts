import { createResource, createSignal } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import type { Panel } from "../panel-model"

type Part = { readonly name: string; readonly installed?: string; readonly on: boolean }

// The last answer, so the tab does not come and go each time the Marketplace is opened.
const [last, setLast] = createSignal<readonly Part[]>([])

/** The parts of our own there are for this OpenRho. */
export function useParts() {
  const sdk = useServerSDK()
  const platform = usePlatform()

  createResource(async () => {
    const answer = await sdk.api.experimental.config.addon.list().catch(() => undefined)

    if (answer) setLast(answer.items)
  })

  const driverho = () => last().find((part) => part.name === "driverho")

  return {
    driverho,
    /** Its card here, or its own page while there is no part of it for this OpenRho. */
    openDriveRho: (navigate: (panel: Panel) => void) =>
      driverho() ? navigate("addons") : platform.openExternal("https://rhobear.ai/driverho"),
  }
}

export type Parts = ReturnType<typeof useParts>
