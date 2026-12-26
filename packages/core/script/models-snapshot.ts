import { gzipSync } from "node:zlib"
import type { BunPlugin } from "bun"
import { Effect, Option, Schema } from "effect"
import { ModelsDev } from "../src/models-dev"

// A floor, not equality: guards against an error page or a truncated body
// that still parses as a small object.
const MINIMUM_PROVIDERS = 100
export const committedSnapshot = new URL("../src/models-dev/snapshot.txt", import.meta.url)

// OpenRho never reads a third-party catalog by default: a maintainer names the mirror to refresh from.
export async function fetchModelsSnapshot(source = process.env.OPENRHO_MODELS_URL) {
  if (!source) throw new Error("Set OPENRHO_MODELS_URL to the catalog mirror to refresh the snapshot from")
  const url = `${source}${ModelsDev.catalogPath}`
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${url} returned ${response.status} ${response.statusText}`)
  return validateModelsSnapshot(houseCatalog(await response.text()))
}

// Model fields openrho never reads. Dropping them keeps the bundled copy small; every
// other field, including ones models.dev adds later, is kept as published.
const UNUSED_MODEL_FIELDS = new Set([
  "description",
  "canonical_id",
  "knowledge",
  "last_updated",
  "deprecation_date",
  "open_weights",
  "metadata",
])

const Entry = Schema.Record(Schema.String, Schema.Unknown)
const Catalog = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.StructWithRest(Schema.Struct({ models: Schema.Record(Schema.String, Entry) }), [Entry]),
  ),
)
const decodeApis = Schema.decodeUnknownOption(
  Schema.Record(
    Schema.String,
    Schema.Struct({
      base_url: Schema.optional(Schema.String),
      sdk: Schema.optional(Schema.Struct({ opencodeai: Schema.optional(Schema.String) })),
    }),
  ),
)

// OpenRho is a hard fork: what upstream serves (Zen, Go) is never listed, so nothing calls its servers.
const theirs = (model: Readonly<Record<string, unknown>>) =>
  Object.values(Option.getOrElse(decodeApis(model.api), () => ({}))).some(
    (api) => ModelsDev.servedUpstream(api.base_url) || api.sdk?.opencodeai?.includes("/providers/opencode"),
  )

// The house rules for a catalog from elsewhere, for the list this build ships and for the one we serve.
export function houseCatalog(text: string) {
  const catalog = Schema.decodeUnknownSync(Catalog)(text)
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(catalog).flatMap(([id, provider]) => {
        const models = Object.entries(provider.models).filter(([, model]) => !theirs(model))
        const doc = typeof provider.doc === "string" ? provider.doc : undefined
        if (ModelsDev.servedUpstream(doc) || (models.length === 0 && Object.keys(provider.models).length > 0))
          return []
        return [
          [
            id,
            {
              ...provider,
              models: Object.fromEntries(
                models.map(([modelID, model]) => [
                  modelID,
                  Object.fromEntries(Object.entries(model).filter(([key]) => !UNUSED_MODEL_FIELDS.has(key))),
                ]),
              ),
            },
          ],
        ]
      }),
    ),
  )
}

async function validateModelsSnapshot(text: string) {
  const providers = (await Effect.runPromise(ModelsDev.decodeSnapshot(text))).length
  if (providers < MINIMUM_PROVIDERS)
    throw new Error(`models.dev catalog has ${providers} providers, expected at least ${MINIMUM_PROVIDERS}`)
  return { text, providers }
}

async function compile(text: string) {
  const { snapshots, dateCosts } = await Effect.runPromise(ModelsDev.decodeSnapshotForCompile(text))
  const compiled: ModelsDev.CompiledSnapshot = {
    base: gzipSync(JSON.stringify(snapshots), { level: 9 }).toString("base64"),
    dateCosts,
  }
  return { compiled, providers: snapshots.length }
}

export async function compileModelsSnapshot(text: string): Promise<ModelsDev.CompiledSnapshot> {
  return (await compile(text)).compiled
}

export function compiledModelsSnapshotModule(compiled: ModelsDev.CompiledSnapshot) {
  return `export const bundled = ${JSON.stringify(compiled)}\n`
}

export async function bundledModelsSnapshot() {
  const file = process.env.OPENRHO_MODELS_SNAPSHOT
  const { compiled, providers } = await compile(await Bun.file(file ?? committedSnapshot).text())
  if (file) {
    if (providers < MINIMUM_PROVIDERS)
      throw new Error(`models.dev catalog has ${providers} providers, expected at least ${MINIMUM_PROVIDERS}`)
    console.log(`bundling models.dev catalog from ${file} (${providers} providers)`)
  }
  return compiled
}

export function modelsSnapshotPlugin(compiled: ModelsDev.CompiledSnapshot): BunPlugin {
  const contents = compiledModelsSnapshotModule(compiled)
  return {
    name: "openrho-models-snapshot",
    setup(build) {
      build.onLoad({ filter: /models-dev[/\\]bundled\.[jt]s$/ }, () => ({ contents, loader: "js" }))
    },
  }
}
