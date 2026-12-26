export * as EnvSecret from "./env-secret.js"

import { and, asc, eq, isNull, or } from "drizzle-orm"
import { Clock, Context, Effect, Layer, Schema } from "effect"
import { EnvSecret } from "@openrho/schema/env-secret"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Bus } from "./bus.js"
import { CredentialSeal } from "./credential/seal.js"
import { Database } from "./database/database.js"
import { EnvSecretRedact } from "./env-secret/redact.js"
import { EnvSecretTable } from "./env-secret/sql.js"
import type { ProjectSchema } from "./project/schema.js"
import { ProjectTable } from "./project/sql.js"

export const ID = EnvSecret.ID
export type ID = EnvSecret.ID

export const Name = EnvSecret.Name
export type Name = EnvSecret.Name

export const { PASTED, pasted } = EnvSecret

/** What the agent is told about a pasted value. */
export const PASTED_USE =
  'A command gets it only when the command names it, for example API_KEY="$PASTED_API_KEY" npm test; no other command has it. Use it only for what the user asked, and never put it in place of a value the project uses already.'

export const Scope = EnvSecret.Scope
export type Scope = EnvSecret.Scope

export const Summary = EnvSecret.Summary
export type Summary = EnvSecret.Summary

export const SetInput = EnvSecret.SetInput
export type SetInput = EnvSecret.SetInput

export const RemoveInput = EnvSecret.RemoveInput
export type RemoveInput = EnvSecret.RemoveInput

export const Event = EnvSecret.Event

const RESERVED_NAMES = new Set([
  "PATH",
  "HOME",
  "USER",
  "SHELL",
  "IFS",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "BUN_OPTIONS",
  "OPENRHO_SESSION_ID",
  "OPENRHO_PASSWORD",
  "OPENRHO_FLAGS",
  "OPENRHO_CONFIG",
])

export class InvalidError extends Schema.TaggedError<InvalidError>()("EnvSecret.InvalidError", {
  message: Schema.String,
  field: Schema.optionalKey(Schema.String),
}) {}

export interface ListInput {
  readonly projectID?: ProjectSchema.ID
  readonly scope?: Scope
}

export interface Interface {
  /** Returns write-only metadata summaries for stored secrets. Never exposes secret values. */
  readonly list: (input?: ListInput) => Effect.Effect<Summary[]>
  /**
   * Creates or rotates a stored secret and emits an update event. Never logs the value. With `unique`, for a pasted
   * value, it never overwrites: the entry that already holds the value answers, else it gets a free PASTED_ name.
   */
  readonly set: (input: SetInput) => Effect.Effect<Summary, InvalidError>
  /** Removes a stored secret if present and emits an update event. */
  readonly remove: (input: RemoveInput) => Effect.Effect<void, InvalidError>
  /**
   * Internal-only runtime resolver for shell injection.
   * Project-scoped secrets override global secrets of the same name. With `command` a pasted value is left out unless
   * the command names it.
   */
  readonly resolve: (projectID: ProjectSchema.ID, command?: string) => Effect.Effect<Record<string, string>>
  /** Cached per-project redactor covering active and recently rotated/removed secrets. */
  readonly redactor: (projectID: ProjectSchema.ID) => Effect.Effect<EnvSecretRedact.Redactor>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/EnvSecret") {}

const scopeKey = (scope: Scope, projectID: ProjectSchema.ID | undefined) =>
  scope === "global" ? "global" : `project:${projectID}`

const freeName = (name: Name, taken: ReadonlySet<Name>) => {
  const free = (candidate: Name) => !taken.has(candidate) && !RESERVED_NAMES.has(candidate)
  if (free(name)) return name
  for (let index = 2; ; index++) {
    // The number has to fit into the longest name the store takes.
    const candidate = Name.make(`${name.slice(0, 120)}_${index}`)
    if (free(candidate)) return candidate
  }
}

const toSummary = (row: typeof EnvSecretTable.$inferSelect): Summary => ({
  id: row.id,
  name: row.name,
  scope: row.scope,
  ...(row.project_id ? { projectID: row.project_id } : {}),
  timeCreated: row.time_created,
  timeUpdated: row.time_updated,
})

const validateScope = (scope: Scope, projectID: ProjectSchema.ID | undefined) => {
  if (scope === "project" && !projectID)
    return Effect.fail(
      new InvalidError({ field: "projectID", message: "projectID is required for project-scoped secrets" }),
    )
  if (scope === "global" && projectID !== undefined)
    return Effect.fail(
      new InvalidError({ field: "projectID", message: "projectID must be omitted for global secrets" }),
    )
  return Effect.void
}

const listCondition = (input: ListInput | undefined) => {
  if (input?.scope === "global") return eq(EnvSecretTable.scope, "global")
  if (input?.scope === "project" && input.projectID)
    return and(eq(EnvSecretTable.scope, "project"), eq(EnvSecretTable.project_id, input.projectID))
  if (input?.scope === "project") return eq(EnvSecretTable.scope, "project")
  if (input?.projectID)
    return or(
      and(eq(EnvSecretTable.scope, "global"), isNull(EnvSecretTable.project_id)),
      and(eq(EnvSecretTable.scope, "project"), eq(EnvSecretTable.project_id, input.projectID)),
    )
  return undefined
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const bus = yield* Bus.Service
    const seal = yield* CredentialSeal.Service
    const redactors = new Map<ProjectSchema.ID, EnvSecretRedact.Redactor>()
    // Retain values rotated or removed during this server's lifetime so retained shell output files stay scrubbed.
    const retired = new Map<string, Array<{ readonly name: string; readonly value: string }>>()

    const rememberRetired = (key: string, name: string, value: string) => {
      const current = retired.get(key) ?? []
      if (current.some((entry) => entry.name === name && entry.value === value)) return
      retired.set(key, [...current, { name, value }])
    }

    const invalidate = (scope: Scope, projectID: ProjectSchema.ID | undefined) => {
      if (scope === "global") {
        redactors.clear()
        return
      }
      if (projectID) redactors.delete(projectID)
    }

    const list = Effect.fn("EnvSecret.list")(function* (input?: ListInput) {
      const rows = yield* db
        .select()
        .from(EnvSecretTable)
        .where(listCondition(input))
        .orderBy(asc(EnvSecretTable.name), asc(EnvSecretTable.scope), asc(EnvSecretTable.time_created))
        .all()
        .pipe(Effect.orDie)

      return rows.map(toSummary)
    })

    /** A stored value in the clear, or undefined while the system key store is locked or gone. */
    const open = (row: { readonly scope_key: string; readonly name: string; readonly value: string }) =>
      seal.openText(CredentialSeal.envSecretID(row.scope_key, row.name), row.value)

    const rowsFor = (input: ListInput) =>
      db
        .select()
        .from(EnvSecretTable)
        .where(listCondition(input))
        .all()
        .pipe(
          Effect.orDie,
          Effect.flatMap(Effect.forEach((row) => open(row).pipe(Effect.map((clear) => ({ ...row, clear }))))),
        )

    const set = Effect.fn("EnvSecret.set")(function* (given: SetInput) {
      yield* validateScope(given.scope, given.projectID)
      // A global name must be free everywhere, because a project's own entry of that name would hide it there.
      const near = given.unique ? yield* rowsFor(given.projectID ? { projectID: given.projectID } : {}) : []
      const same = near.find(
        (row) =>
          row.clear === given.value &&
          (row.project_id
            ? row.project_id === given.projectID
            : !near.some((other) => other.project_id && other.name === row.name)),
      )
      if (same) return toSummary(same)
      const input = given.unique
        ? { ...given, name: freeName(Name.make(EnvSecret.pasted(given.name)), new Set(near.map((row) => row.name))) }
        : given
      if (RESERVED_NAMES.has(input.name))
        return yield* new InvalidError({
          field: "name",
          message: `Environment variable name is reserved: ${input.name}`,
        })
      if (input.value.length === 0 || input.value.includes("\0"))
        return yield* new InvalidError({ field: "value", message: "Secret value is invalid" })

      if (input.scope === "project" && input.projectID) {
        const project = yield* db
          .select({ id: ProjectTable.id })
          .from(ProjectTable)
          .where(eq(ProjectTable.id, input.projectID))
          .get()
          .pipe(Effect.orDie)
        if (!project)
          return yield* new InvalidError({ field: "projectID", message: `Unknown project: ${input.projectID}` })
      }

      const key = scopeKey(input.scope, input.projectID)
      const previous = yield* db
        .select({ value: EnvSecretTable.value })
        .from(EnvSecretTable)
        .where(and(eq(EnvSecretTable.scope_key, key), eq(EnvSecretTable.name, input.name)))
        .get()
        .pipe(Effect.orDie)
      const replaced = previous && (yield* open({ scope_key: key, name: input.name, value: previous.value }))
      if (replaced !== undefined && replaced !== input.value) rememberRetired(key, input.name, replaced)
      const value = yield* seal.sealText(CredentialSeal.envSecretID(key, input.name), input.value)

      const now = yield* Clock.currentTimeMillis
      const projectID = input.scope === "project" ? (input.projectID ?? null) : null
      const row = yield* db
        .insert(EnvSecretTable)
        .values({
          id: ID.create(),
          name: input.name,
          scope: input.scope,
          scope_key: key,
          project_id: projectID,
          value,
          time_created: now,
          time_updated: now,
        })
        .onConflictDoUpdate({
          target: [EnvSecretTable.scope_key, EnvSecretTable.name],
          set: {
            value,
            time_updated: now,
          },
        })
        .returning()
        .get()
        .pipe(Effect.orDie)

      invalidate(row.scope, row.project_id ?? undefined)
      yield* Effect.logInfo("env secret stored", {
        name: row.name,
        scope: row.scope,
        ...(row.project_id ? { projectID: row.project_id } : {}),
      })
      yield* bus.publish(
        Event.Updated,
        {
          name: row.name,
          scope: row.scope,
          ...(row.project_id ? { projectID: row.project_id } : {}),
        },
        { global: true },
      )
      return toSummary(row)
    })

    const remove = Effect.fn("EnvSecret.remove")(function* (input: RemoveInput) {
      yield* validateScope(input.scope, input.projectID)
      const key = scopeKey(input.scope, input.projectID)
      const deleted = yield* db
        .delete(EnvSecretTable)
        .where(and(eq(EnvSecretTable.scope_key, key), eq(EnvSecretTable.name, input.name)))
        .returning({
          name: EnvSecretTable.name,
          scope: EnvSecretTable.scope,
          project_id: EnvSecretTable.project_id,
          value: EnvSecretTable.value,
        })
        .get()
        .pipe(Effect.orDie)

      if (!deleted) return
      const value = yield* open({ scope_key: key, name: deleted.name, value: deleted.value })
      if (value !== undefined) rememberRetired(key, deleted.name, value)
      invalidate(deleted.scope, deleted.project_id ?? undefined)
      yield* Effect.logInfo("env secret removed", {
        name: deleted.name,
        scope: deleted.scope,
        ...(deleted.project_id ? { projectID: deleted.project_id } : {}),
      })
      yield* bus.publish(
        Event.Updated,
        {
          name: deleted.name,
          scope: deleted.scope,
          ...(deleted.project_id ? { projectID: deleted.project_id } : {}),
        },
        { global: true },
      )
    })

    // `complete` is false while a stored secret cannot be opened.
    const opened = Effect.fnUntraced(function* (projectID: ProjectSchema.ID, command?: string) {
      const rows = yield* db
        .select({
          name: EnvSecretTable.name,
          scope: EnvSecretTable.scope,
          scope_key: EnvSecretTable.scope_key,
          value: EnvSecretTable.value,
        })
        .from(EnvSecretTable)
        .where(
          or(
            and(eq(EnvSecretTable.scope, "global"), isNull(EnvSecretTable.project_id)),
            and(eq(EnvSecretTable.scope, "project"), eq(EnvSecretTable.project_id, projectID)),
          ),
        )
        .all()
        .pipe(Effect.orDie)

      const named = (name: string) =>
        command === undefined || !name.startsWith(EnvSecret.PASTED) || new RegExp(`\\b${name}\\b`, "i").test(command)
      const given = rows.filter((row) => named(row.name))
      const values = (yield* Effect.forEach(given, (row) =>
        open(row).pipe(Effect.map((value) => (value === undefined ? [] : [{ ...row, value }]))),
      )).flat()

      return {
        complete: values.length === given.length,
        values: Object.fromEntries([
          ...values.filter((row) => row.scope === "global").map((row) => [row.name, row.value] as const),
          ...values.filter((row) => row.scope === "project").map((row) => [row.name, row.value] as const),
        ]),
      }
    })

    const resolve = Effect.fn("EnvSecret.resolve")((projectID: ProjectSchema.ID, command?: string) =>
      opened(projectID, command).pipe(Effect.map((result) => result.values)),
    )

    const redactor = Effect.fn("EnvSecret.redactor")(function* (projectID: ProjectSchema.ID) {
      const cached = redactors.get(projectID)
      if (cached) return cached
      const active = yield* opened(projectID)
      const previous = [...(retired.get("global") ?? []), ...(retired.get(scopeKey("project", projectID)) ?? [])]
      const built = EnvSecretRedact.create(active.values, previous)
      // A secret that opens later must be scrubbed too, so an incomplete redactor is not kept.
      if (active.complete) redactors.set(projectID, built)
      return built
    })

    return Service.of({ list, set, remove, resolve, redactor })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Database.node, Bus.node, CredentialSeal.node],
})
