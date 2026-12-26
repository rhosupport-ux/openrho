import type { ConfigEntry, IntegrationInfo } from "@openrho/client/promise"
import { providerAccounts } from "./accounts"

/** What keeps a provider connected, and so what "remove" has to undo. */
export type ProviderPlace =
  /** The person turned it off here; its key and its entry are still there. */
  | { readonly type: "off" }
  /** Keys and sign-ins OpenRho keeps. */
  | { readonly type: "account" }
  /** An entry in the settings file OpenRho writes to. */
  | { readonly type: "entry"; readonly path?: string }
  /** An entry in a file OpenRho leaves alone, such as a project's own. */
  | { readonly type: "file"; readonly path?: string }
  /** A key in the computer's environment. */
  | { readonly type: "env"; readonly name: string }
  /** Found by itself, such as a program running on this computer. */
  | { readonly type: "found" }

const documents = (entries: readonly ConfigEntry[]) => entries.filter((entry) => entry.type === "document")

type Written = NonNullable<Extract<ConfigEntry, { readonly type: "document" }>["info"]["providers"]>[string]

/** Nothing but model names: what "Add a model by its name" writes. It says nothing of the provider or its key. */
export function namesOnly(entry: Written) {
  const models = Object.values(entry.models ?? {})

  return (
    models.length > 0 &&
    Object.keys(entry).every((key) => key === "models") &&
    models.every((model) => Object.keys(model).length === 0)
  )
}

/** The models the person added by name, in the file OpenRho writes to: the ones it can take out again. */
export function addedModels(id: string, entries: readonly ConfigEntry[]) {
  const models = documents(entries).find((entry) => entry.writable)?.info.providers?.[id]?.models

  return Object.entries(models ?? {}).flatMap(([name, model]) => (Object.keys(model).length ? [] : [name]))
}

/** Providers the person turned off in OpenRho, with the names their entries give them. */
export function providersOff(entries: readonly ConfigEntry[]) {
  const own = documents(entries).find((entry) => entry.writable)

  const last = new Map(
    (own?.info.policies ?? []).flatMap((rule) =>
      rule.action === "provider.use" && !/[*?]/.test(rule.resource) ? [[rule.resource, rule.effect] as const] : [],
    ),
  )

  return [...last].flatMap(([id, effect]) =>
    effect === "deny"
      ? [
          {
            id,
            name: documents(entries).findLast((entry) => entry.info.providers?.[id]?.name)?.info.providers?.[id]?.name,
          },
        ]
      : [],
  )
}

export function providerPlace(
  id: string,
  integration: IntegrationInfo | undefined,
  entries: readonly ConfigEntry[],
): ProviderPlace {
  if (providersOff(entries).some((item) => item.id === id)) return { type: "off" }

  if (providerAccounts(integration).length > 0) return { type: "account" }

  // The file with the last word comes first: taking out an entry it repeats would change nothing.
  const written = documents(entries).findLast((entry) => {
    const provider = entry.info.providers?.[id]

    return provider !== undefined && !namesOnly(provider)
  })

  if (written) return { type: written.writable ? "entry" : "file", path: written.path }

  const env = integration?.connections.find((connection) => connection.type === "env")

  return env ? { type: "env", name: env.name } : { type: "found" }
}
