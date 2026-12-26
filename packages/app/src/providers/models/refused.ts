import type { ConnectionInfo } from "@openrho/client/promise"
import { createEffect, createMemo, createSignal, onCleanup, untrack } from "solid-js"
import { createStore } from "solid-js/store"
import { accountMeter } from "@/openrho/model"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"

export type Refusal = "key" | "credit"

/**
 * Whether a refusal still holds. The server drops one when the provider answers again, so someone who just bought a
 * plan or credit would still read "no credit" before that answer: what the account has left now says otherwise.
 */
export const holds = (reason: Refusal | undefined, providerName: string | undefined) =>
  reason === "credit" && accountMeter(providerName)?.empty === false ? undefined : reason

/**
 * The providers whose last answer rejected this computer's key or said its account has no credit. The server keeps the
 * list; it is read again when a step ends either way or a sign-in changes.
 */
export function useRefused() {
  const sdk = useServerSDK()
  const providers = useProviders(() => undefined)
  // A signal and not a resource: no screen may wait on this list.
  const [refused, setRefused] = createSignal<readonly { providerID: string; reason: Refusal }[]>()
  const refetch = async () => void setRefused((await sdk.api.experimental.provider.refused().catch(() => [])) ?? [])
  const again = () => void refetch()

  again()

  for (const type of ["session.step.failed", "integration.updated"] as const) onCleanup(sdk.event.on(type, again))
  // An answer only matters to a provider that refused before.
  onCleanup(sdk.event.on("session.step.ended", () => (refused()?.length ? again() : undefined)))

  return {
    /** False until the first read is back. */
    ready: () => refused() !== undefined,
    reason: (providerID: string): Refusal | undefined =>
      holds(refused()?.find((row) => row.providerID === providerID)?.reason, providers.all().get(providerID)?.name),
    refetch,
  }
}

/** The first item whose provider has not refused. None when every one has: a dead key must not be picked for anyone. */
export const preferWorking = <T extends { providerID: string }>(
  items: readonly T[],
  refused: (providerID: string) => Refusal | undefined,
): T | undefined => items.find((item) => !refused(item.providerID))

type Model = { providerID: string; modelID: string }

// Models the person picked since the app opened. Not kept: a pick from an earlier run may be on a key that died since.
const [picks, setPicks] = createStore<Record<string, true | undefined>>({})

const pickID = (model: Model) => `${model.providerID}/${model.modelID}`

export const handPicked = {
  add: (model: Model) => setPicks(pickID(model), true),
  has: (model: Model) => picks[pickID(model)] === true,
}

/**
 * The first model that is somebody's choice. One kept from before, or from the settings, whose provider refuses now is
 * nobody's: it cannot answer, and staying picked it would hide the others. One picked by hand in this run stays.
 */
export const chosenModel = <T extends Model>(
  items: readonly (T | undefined)[],
  refused: (providerID: string) => Refusal | undefined,
): T | undefined => items.find((item) => !!item && (handPicked.has(item) || !refused(item.providerID)))

/** The connected providers and why each refused, when every one of them did; else none. */
export const allRefused = (
  connected: readonly { id: string; name: string; models: object }[],
  refused: (providerID: string) => Refusal | undefined,
) => {
  // One with no models could not be picked anyway.
  const usable = connected.filter((provider) => Object.keys(provider.models).length > 0)

  const rows = usable.flatMap(({ id, name }) => {
    const reason = refused(id)

    return reason ? [{ id, name, reason }] : []
  })

  return rows.length === usable.length ? rows : []
}

/**
 * A connection worth one short test before it silently becomes the default: a key, stored or found in the environment.
 * A signed-in plan is left alone, since a test would spend one of its requests.
 */
export const testable = (connection: ConnectionInfo | undefined) =>
  connection?.type === "env" || (connection?.type === "credential" && connection.method === "key")

// Tried since the app opened, by server, provider and connection. Shared, so a second composer waits for the same try.
const [tried, setTried] = createStore<Record<string, "running" | "works" | "failed" | undefined>>({})

const settled = (id: string) => tried[id] === "works" || tried[id] === "failed"

/** The first target not tried yet, so one dead key after another gets its turn; else the last, with its answer. */
export const nextTrial = <T extends { id: string }>(targets: readonly T[]): T | undefined =>
  targets.find((target) => !settled(target.id)) ?? targets.at(-1)

/**
 * Tries each target once per run and says whether the answer is still out, so a message can wait for it. `target` is
 * "unknown" while it cannot be told yet. The wait ends after `limit` without cancelling the try: a slow provider
 * must not hold the box. `unproven` goes on until the try says yes: until then only the person may send to it.
 */
export function createTrial(input: {
  target: () => { id: string; run: () => Promise<boolean> } | "unknown" | undefined
  limit?: number
}) {
  const [late, setLate] = createSignal(false)

  const waiting = createMemo(() => {
    const target = input.target()

    return target === "unknown" || (!!target && !settled(target.id))
  })

  createEffect(() => {
    const target = input.target()

    if (!target || target === "unknown" || untrack(() => tried[target.id])) return
    setTried(target.id, "running")
    void target.run().then(
      (works) => setTried(target.id, works ? "works" : "failed"),
      () => setTried(target.id, "failed"),
    )
  })
  createEffect(() => {
    if (!waiting()) return
    const timer = setTimeout(() => setLate(true), input.limit ?? 3000)
    onCleanup(() => clearTimeout(timer))
  })

  return Object.assign(() => waiting() && !late(), {
    unproven: () => {
      const target = input.target()

      return target === "unknown" || (!!target && tried[target.id] !== "works")
    },
  })
}

/**
 * Tries a model that is about to become the default without anyone choosing it. A key that is dead or out of credit is
 * then known before the first message, and the next provider takes its place. Each connection is tried once per run,
 * also one that refused before: it may have been topped up since, and those are only candidates when nothing works.
 * Returns whether that is still being found out.
 */
export function useTrial(input: {
  refused: ReturnType<typeof useRefused>
  directory: () => string | undefined
  candidates: () => readonly { providerID: string; modelID: string }[] | "unknown"
}) {
  const sdk = useServerSDK()
  const data = useData()
  const integrations = useIntegrations(input.directory)

  return createTrial({
    target: () => {
      const candidates = input.candidates()

      if (candidates === "unknown") return candidates

      if (candidates.length === 0) return

      if (!integrations.ready()) return "unknown"

      return nextTrial(candidates.flatMap((model) => trial(model) ?? []))
    },
  })

  function trial(model: { providerID: string; modelID: string }) {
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
          .then(
            () => true,
            () => false,
          )
          .then(async (works) => {
            await input.refused.refetch()

            return works
          }),
    }
  }
}
