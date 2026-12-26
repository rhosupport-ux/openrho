import type { WebSearch } from "@openrho/schema/websearch"
import type { WebSearchApi } from "@openrho/client/effect/api"
import type { Effect } from "effect"
import type { Transform } from "./registration.js"

export interface WebSearchDefinition {
  readonly id: string
  readonly name: string
  /** Picked for nobody: it answers only somebody who chose it by name. */
  readonly named?: boolean
  /** True while this is the service that answers somebody who has chosen none. */
  readonly first?: () => boolean
  readonly execute: (input: WebSearch.ProviderInput) => Effect.Effect<readonly WebSearch.Result[], unknown>
}

export interface WebSearchDomain extends WebSearchApi<unknown> {
  readonly transform: Transform<WebSearchEditor>
  readonly reload: () => Effect.Effect<void>
}

export interface WebSearchEditor {
  add(definition: WebSearchDefinition): void
  readonly default: {
    get(): string | false | undefined
    set(selection: string | false): void
  }
}
