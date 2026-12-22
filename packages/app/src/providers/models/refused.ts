import type { ConnectionInfo } from "@opencode/client/promise"
import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

export type Refusal = "key" | "credit"

/**
 * The providers whose last answer rejected this computer's key or said its account has no credit. The server keeps the
 * list; it is read again when a step ends either way or a sign-in changes.
 */
export function useRefused() {
  const sdk = useServerSDK()
  // A signal and not a resource: no screen may wait on this list.
  const [refused, setRefused] = createSignal<readonly { providerID: string; reason: Refusal }[]>()
  const refetch = async () => void setRefused(await sdk.api.experimental.provider.refused().catch(() => []))
  const again = () => void refetch()

  again()

  for (const type of ["session.step.failed", "integration.updated"] as const) onCleanup(sdk.event.on(type, again))
  // An answer only matters to a provider that refused before.
  onCleanup(sdk.event.on("session.step.ended", () => (refused()?.length ? again() : undefined)))

  return {
    /** False until the first read is back. */
    ready: () => refused() !== undefined,
    reason: (providerID: string): Refusal | undefined =>
      refused()?.find((row) => row.providerID === providerID)?.reason,
    refetch,
  }
}

/** The first item whose provider has not refused, else the first there is: a refused model still beats none. */
export const preferWorking = <T extends { providerID: string }>(
  items: readonly T[],
  refused: (providerID: string) => Refusal | undefined,
): T | undefined => items.find((item) => !refused(item.providerID)) ?? items[0]

/**
 * A connection worth one short test before it silently becomes the default: a key, stored or found in the environment.
 * A signed-in plan is left alone, since a test would spend one of its requests.
 */
export const testable = (connection: ConnectionInfo | undefined) =>
  connection?.type === "env" || (connection?.type === "credential" && connection.method === "key")

// Tried since the app opened, by server, provider and connection. Shared, so a second composer waits for the same try.
const [tried, setTried] = createStore<Record<string, "running" | "settled" | undefined>>({})

/**
 * Tries each target once per run and says whether the answer is still out, so a message can wait for it. `target` is
 * "unknown" while it cannot be told yet. The wait ends after `limit` without cancelling the try: a slow provider
 * must not hold a message.
 */
export function createTrial(input: {
  target: () => { id: string; run: () => Promise<unknown> } | "unknown" | undefined
  limit?: number
}) {
  const [late, setLate] = createSignal(false)

  const waiting = createMemo(() => {
    const target = input.target()

    return target === "unknown" || (!!target && tried[target.id] !== "settled")
  })

  createEffect(() => {
    const target = input.target()

    if (!target || target === "unknown" || untrack(() => tried[target.id])) return
    setTried(target.id, "running")
    const settled = () => setTried(target.id, "settled")
    void target.run().then(settled, settled)
  })
  createEffect(() => {
    if (!waiting()) return
    const timer = setTimeout(() => setLate(true), input.limit ?? 3000)
    onCleanup(() => clearTimeout(timer))
  })

  return () => waiting() && !late()
}

/**
 * Tries a model that is about to become the default without anyone choosing it. A key that is dead or out of credit is
 * then known before the first message, and the next provider takes its place. Each connection is tried once per run,
 * also one that refused before: it may have been topped up since, and it is only a candidate when nothing else works.
 * Returns whether that is still being found out.
 */
export function useTrial(input: {
  refused: ReturnType<typeof useRefused>
  directory: () => string | undefined
  candidate: () => { providerID: string; modelID: string } | "unknown" | undefined
}) {
  const sdk = useServerSDK()
  const data = useData()
  const integrations = useIntegrations(input.directory)

  return createTrial({
    target: () => {
      const model = input.candidate()

      if (!model || model === "unknown") return model
      if (!integrations.ready()) return "unknown"
      const directory = input.directory()

      const provider = data.location.provider
        .list(directory ? { directory } : undefined)
        ?.find((row) => row.id === model.providerID)

      const connection = integrations.list().find((row) => row.id === (provider?.integrationID ?? model.providerID))
        ?.connections[0]

      if (!connection || !testable(connection)) return
      const name = connection.type === "env" ? connection.name : connection.id

      return {
        id: [sdk.scope, model.providerID, name].join("\n"),
        run: () =>
          sdk.api.experimental.generate
            .text({ prompt: "Reply with the word OK.", model: { providerID: model.providerID, id: model.modelID } })
            // Why it failed is the server's to record; anything but a refusal leaves the model in place.
            .catch(() => undefined)
            .then(input.refused.refetch),
      }
    },
  })
}
