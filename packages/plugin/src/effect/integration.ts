import type { ConnectionInfo } from "@openrho/client"
import type { IntegrationApi } from "@openrho/client/effect/api"
import { Connection } from "@openrho/schema/connection"
import { Credential } from "@openrho/schema/credential"
import { Form } from "@openrho/schema/form"
import type { Effect, Scope } from "effect"
import type { Transform } from "./registration.js"

/** `metadata.source` says what an integration is for when it brings no models: "mcp", "websearch". */
type IntegrationRef = { id: string; name: string; metadata?: Record<string, any> }

export interface IntegrationOAuthMethod {
  readonly id: string
  readonly type: "oauth"
  readonly label: string
  readonly form?: Form.Fields
}

export interface IntegrationCommandMethod {
  readonly id: string
  readonly type: "command"
  readonly label: string
  readonly command: ReadonlyArray<string>
  /** The program signs in and keeps its own credentials: only a reference is saved, never what it prints. */
  readonly external?: true
}

export interface IntegrationKeyMethod {
  readonly type: "key"
  readonly label?: string
  readonly form?: Form.Fields
}

export interface IntegrationExternalMethod {
  readonly id: string
  readonly type: "external"
  readonly label: string
  readonly form?: Form.Fields
}

export interface IntegrationEnvMethod {
  readonly type: "env"
  readonly names: ReadonlyArray<string>
}

export type IntegrationMethod =
  | IntegrationOAuthMethod
  | IntegrationCommandMethod
  | IntegrationKeyMethod
  | IntegrationExternalMethod
  | IntegrationEnvMethod

export type IntegrationOAuthAuthorization = {
  readonly url: string
  readonly instructions: string
  readonly expiresAt?: number
} & (
  | {
      readonly mode: "auto"
      readonly callback: Effect.Effect<Credential.OAuth, unknown>
      /**
       * Accepts the redirect URL a user pasted when the browser could not reach this machine, and settles `callback`
       * with it. Check the URL's `state` as the browser path does; a failure rejects only this paste.
       */
      readonly submit?: (redirect: string) => Effect.Effect<void, unknown>
    }
  | {
      readonly mode: "code"
      readonly callback: (code: string) => Effect.Effect<Credential.OAuth, unknown>
    }
)
export type IntegrationOAuthMethodRegistration = {
  readonly integrationID: string
  readonly method: IntegrationOAuthMethod
  readonly authorize: (answer: Form.Answer) => Effect.Effect<IntegrationOAuthAuthorization, unknown, Scope.Scope>
  readonly refresh?: (credential: Credential.OAuth) => Effect.Effect<Credential.OAuth, unknown>
  /** Signs the credential out remotely before it is removed. A failure is logged and the credential is still removed. */
  readonly revoke?: (credential: Credential.OAuth) => Effect.Effect<void, unknown>
  /** A failure of `revoke` fails the removal and keeps the local credential for retry, for a sign-out that must be confirmed. */
  readonly revokeRequired?: boolean
  /**
   * Wraps saving a finished sign-in's credential, for a sign-in a sign-out must not race (RHO): it can hold the
   * account lock and refuse a credential whose account was signed out after the sign-in returned.
   */
  readonly persist?: (credential: Credential.OAuth, save: Effect.Effect<void, unknown>) => Effect.Effect<void, unknown>
  /**
   * Kept for sign-ins already saved (they refresh and keep their label), and offered for no new one (RHO).
   */
  readonly retired?: boolean
  /** The other saved credentials a confirmed required sign-out also ended (the same session); they go with it. */
  readonly retires?: (removed: Credential.OAuth, other: Credential.OAuth) => boolean
  /**
   * Whether a saved credential belongs to the account that just signed in. Signing in again renews that one in place of
   * adding a second row; every other account stays. Without it, every sign-in adds a row.
   */
  readonly same?: (saved: Credential.OAuth, renewed: Credential.OAuth) => boolean
  readonly label?: (credential: Credential.OAuth) => string | undefined
}
export type IntegrationMethodRegistration =
  | IntegrationOAuthMethodRegistration
  | {
      readonly integrationID: string
      readonly method: IntegrationCommandMethod
    }
  | {
      readonly integrationID: string
      readonly method: IntegrationKeyMethod
    }
  | {
      readonly integrationID: string
      readonly method: IntegrationExternalMethod
    }
  | {
      readonly integrationID: string
      readonly method: IntegrationEnvMethod
    }

export interface IntegrationEditor {
  list(): readonly IntegrationRef[]
  get(id: string): IntegrationRef | undefined
  update(id: string, update: (integration: IntegrationRef) => void): void
  remove(id: string): void
  readonly method: {
    list(integrationID: string): readonly IntegrationMethod[]
    /** Adds or replaces a method; `first` puts a new one ahead of the integration's other methods. */
    update(input: IntegrationMethodRegistration, options?: { readonly first?: boolean }): void
    remove(integrationID: string, method: IntegrationMethod): void
  }
}

export interface IntegrationDomain extends Omit<IntegrationApi<unknown>, "wellknown"> {
  readonly transform: Transform<IntegrationEditor>
  readonly reload: () => Effect.Effect<void>
  readonly connection: {
    readonly active: (integrationID: string) => Effect.Effect<ConnectionInfo | undefined>
    readonly resolve: (connection: ConnectionInfo) => Effect.Effect<Credential.Value | undefined, unknown>
    /** Reports a problem with a connection, such as a required sign-in; `undefined` clears it. */
    readonly status: (input: {
      readonly integrationID: string
      readonly connection: ConnectionInfo
      readonly status: Connection.Status | undefined
    }) => Effect.Effect<void>
  }
}
