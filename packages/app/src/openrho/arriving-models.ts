import { createMemo } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useServerSDK } from "@/runtime/server/client"
import { RHOBEAR } from "./account"

/** Signed in to RHOBEAR, and its models are not here yet. The server keeps asking by itself; `ask` has it ask at once. */
export function useArrivingModels(directory: () => string | undefined) {
  const rhobear = useServerSDK().api.experimental.rhobear
  const integrations = useIntegrations(directory)
  const providers = useProviders(directory)

  const arriving = createMemo(
    () =>
      integrations.ready() &&
      providers.ready() &&
      integrations.list().some((row) => row.id === RHOBEAR && row.connections.length > 0) &&
      !providers.connected().some((provider) => provider.id === RHOBEAR),
  )

  // Reading the credit has the server read the whole account again: models, prices, plan and credit.
  const ask = () => rhobear.credit().catch(() => undefined)

  return { arriving, ask }
}
