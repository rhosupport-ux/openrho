/** What the new chat screen shows on a fresh install: wait for the catalogs, ask for the RHOBEAR sign-in, or chat. */
export function firstRun(anyConnection: boolean | undefined) {
  if (anyConnection === undefined) return "wait" as const
  return anyConnection ? ("chat" as const) : ("sign-in" as const)
}

/**
 * How the sign-in screen opens OpenCode's connect dialog: at one provider alone (Sign in with RHOBEAR), or at the
 * whole list (Use another provider); at the server's default location when the new chat has no folder yet.
 */
export function signInDialog(provider: string | undefined, directory: string | undefined) {
  return { provider, standalone: provider !== undefined, defaultLocation: directory === undefined }
}
