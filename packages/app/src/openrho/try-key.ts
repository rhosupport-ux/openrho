import type { ModelListOutput } from "@openrho/client/promise"
import type { Refusal } from "@/providers/models/refused"
import type { ServerApi } from "@/runtime/server/api"
import { formatServerError } from "@/runtime/server/errors"
import { firstToEnd, trialModels } from "./paste-key-model"

type Model = ModelListOutput["data"][number]

type Failure = {
  ok: false
  reason: "rejected" | "credit" | "silent" | "no-models"
  /** What the last model said when none answered. */
  error?: unknown
  /** The connections this try left behind; the next try takes them away, so a second press is not a second key. */
  kept: readonly string[]
}

export type TriedKey = { ok: true; models: number; model: Model } | Failure

export const KEY_WAITS = {
  /** For the provider's models to show up after its key. */
  catalog: 15_000,
  /** For one model to answer. */
  answer: 60_000,
  /** A model still silent after this gets company: the next one is tried beside it. */
  slow: 8_000,
}

/**
 * Stores a key in the server's own key store and tries it on a real model at once: a saved key is not a working one.
 * A key the provider rejects is taken out again.
 */
export async function tryKey(
  api: ServerApi,
  input: {
    integrationID: string
    directory?: string
    key: string
    answer?: Parameters<ServerApi["integration"]["connect"]["key"]>[0]["answer"]
    kept?: readonly string[]
    /**
     * The key this one takes the place of: it keeps that name, and the old key goes only once the new one answered.
     * When it did not, the new one goes and the old one stays in use.
     */
    replaces?: { id: string; label: string }
    /** Called after each of its steps really happened: 1, the key is kept; 2, its models are here. */
    onStep?: (done: number) => void
  },
  waits = KEY_WAITS,
): Promise<TriedKey> {
  const { integrationID } = input
  const location = input.directory ? { directory: input.directory } : undefined

  const connections = async () => {
    const found = await api.integration.get({ integrationID, location })

    return (found.data?.connections ?? []).flatMap((row) => (row.type === "credential" ? [row.id] : []))
  }

  const remove = (ids: readonly string[]) =>
    Promise.all(ids.map((credentialID) => api.credential.remove({ credentialID })))

  // The provider's models appear a moment after its key does.
  const models = async () => {
    const until = Date.now() + waits.catalog

    while (Date.now() < until) {
      const [providers, catalog] = await Promise.all([api.provider.list({ location }), api.model.list({ location })])

      const own = new Set(
        providers.data.filter((row) => (row.integrationID ?? row.id) === integrationID).map((row) => row.id),
      )

      const found = catalog.data.filter((row) => own.has(row.providerID))

      if (found.length) return found
      await new Promise((done) => setTimeout(done, 400))
    }

    return []
  }

  const before = await connections()
  await api.integration.connect.key({
    integrationID,
    location,
    key: input.key,
    answer: input.answer,
    label: keyLabel(input.key),
  })
  input.onStep?.(1)
  await remove((input.kept ?? []).filter((id) => before.includes(id)))
  const added = async () => (await connections()).filter((id) => !before.includes(id))

  const { replaces } = input

  const fail = async (failure: Omit<Failure, "ok" | "kept">): Promise<Failure> => {
    const left = await added()

    if (!replaces && failure.reason !== "rejected") return { ok: false, ...failure, kept: left }
    await remove(left)

    if (replaces) await api.credential.activate({ credentialID: replaces.id })

    return { ok: false, ...failure, kept: [] }
  }

  const catalog = await models()
  const trials = trialModels(catalog)

  if (!trials.length) return fail({ reason: "no-models" })
  input.onStep?.(2)

  const outcome = await firstToEnd<Model, { model?: Model; reason?: Refusal }>(
    trials,
    async (model, signal) => {
      try {
        await api.experimental.generate.text(
          { prompt: "Reply with the word OK.", model: { providerID: model.providerID, id: model.id } },
          { signal: AbortSignal.any([signal, AbortSignal.timeout(waits.answer)]) },
        )

        return { end: { model } }
      } catch (error) {
        const refused = signal.aborted ? [] : await api.experimental.provider.refused().catch(() => [])
        const reason = refused.find((row) => row.providerID === model.providerID)?.reason

        return reason ? { end: { reason } } : { failed: error }
      }
    },
    waits.slow,
  )

  if ("failed" in outcome) return fail({ reason: "silent", error: outcome.failed })

  if (outcome.end.model) {
    if (replaces) {
      await Promise.all(
        (await added()).map((credentialID) =>
          api.credential.update({ credentialID, label: newLabel(replaces.label, input.key) }),
        ),
      )
      await remove([replaces.id])
    }

    return { ok: true, models: catalog.length, model: outcome.end.model }
  }

  return fail({ reason: outcome.end.reason === "credit" ? "credit" : "rejected" })
}

const TAIL = "…"

/** A key is told from another one by its last four signs; a short one shows nothing of itself. */
export const keyLabel = (key: string) => (key.trim().length >= 20 ? `${TAIL}${key.trim().slice(-4)}` : undefined)

/** A name somebody gave stays; one made of the old key's last signs would now be wrong. */
const newLabel = (label: string, key: string) => (label.startsWith(TAIL) ? (keyLabel(key) ?? label) : label)

/** Why a key can't be used yet, for the person who pasted it. */
export function keyProblem(
  tried: Failure,
  provider: string,
  t: Parameters<typeof formatServerError>[1] & {},
  /** The key was to take another one's place, which is still in use. */
  change = false,
) {
  if (change) return `${changeProblem(tried, provider, t)} ${t("openrho.key.oldStays")}`

  if (tried.reason === "rejected") return t("openrho.key.rejected", { provider })

  if (tried.reason === "credit") return t("openrho.key.noCredit", { provider })

  if (tried.reason === "no-models") return t("openrho.key.noModels", { provider })

  return t("openrho.key.noAnswer", { provider, error: formatServerError(tried.error, t) })
}

function changeProblem(tried: Failure, provider: string, t: Parameters<typeof formatServerError>[1] & {}) {
  if (tried.reason === "rejected") return t("openrho.key.rejected", { provider })

  if (tried.reason === "credit") return t("openrho.key.noCredit", { provider })

  if (tried.reason === "no-models") return t("openrho.key.change.noModels", { provider })

  return t("openrho.key.change.noAnswer", { provider, error: formatServerError(tried.error, t) })
}
