export * as Dpapi from "./dpapi.js"

/** Windows' own protection of a user's secrets (DPAPI), called without starting another program. */
export interface Dpapi {
  readonly protect: (secret: Uint8Array) => Uint8Array
  readonly unprotect: (blob: Uint8Array) => Uint8Array
}

/** Without `bun:ffi` (the Node build) there is no direct call. */
export const open = (): Dpapi | undefined => undefined
