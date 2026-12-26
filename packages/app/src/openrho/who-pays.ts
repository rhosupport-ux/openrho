import type { Accessor } from "solid-js"
import { useIntegrations } from "@/providers/catalog/integrations"
import { RHOBEAR } from "./account"
import { ON_THIS_COMPUTER } from "./local-providers"
import { useT } from "./use-t"

type Provider = { readonly id: string; readonly name: string }

export type Payer = "credit" | "here" | "plan" | "key"

/** Our own provider's name may carry the balance ("RHOBEAR · $0.08"), which stands elsewhere. */
export const providerName = (provider: Provider) => provider.name.split(" · ")[0]!

export const isOurs = (providerID: string) => providerID === RHOBEAR || providerID.startsWith(`${RHOBEAR}-`)

/** Who is paid for a provider's models, and in words: the same model may stand under us and under a key of one's own. */
export function useWhoPays(directory: Accessor<string | undefined>) {
  const t = useT()
  const integrations = useIntegrations(directory)

  const payer = (providerID: string): Payer => {
    if (isOurs(providerID)) return "credit"

    if (ON_THIS_COMPUTER.has(providerID)) return "here"
    const connection = integrations.list().find((item) => item.id === providerID)?.connections[0]

    return connection?.type === "credential" && connection.method === "oauth" ? "plan" : "key"
  }

  return {
    payer,
    words: (provider: Provider) => t(`openrho.pays.${payer(provider.id)}`, { name: providerName(provider) }),
  }
}
