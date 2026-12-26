// Runtime entries report a name and a status, never their command, so a name alone cannot tell Marketplace's pinned
// entry from an unrelated server someone added under the same name. Marketplace owns only what it added in this app,
// in that server and folder, and has not seen disappear since; a plugin's entry is never its own. A hosted entry
// always carries the runtime's credential ID, so it is ours only when that ID is the one derived for our endpoint.
// Everything else under a reserved name belongs to someone else and is managed from Extensions.
export type RuntimeEntry = { name: string; integrationID?: string }

export function createOwnership() {
  const owned = new Set<string>()
  const key = (scope: string, name: string) => JSON.stringify([scope, name])

  return {
    claim: (scope: string, name: string) => void owned.add(key(scope, name)),
    release: (scope: string, name: string) => void owned.delete(key(scope, name)),
    /** Forgets every claim in this scope whose entry is no longer listed. */
    observe(scope: string, entries: RuntimeEntry[]) {
      const present = new Set(entries.map((entry) => key(scope, entry.name)))

      for (const item of owned) if (JSON.parse(item)[0] === scope && !present.has(item)) owned.delete(item)
    },
    /** `hosted` is the credential ID the runtime derives for Marketplace's own hosted endpoint; any other ID is not ours. */
    owns: (scope: string, entry: RuntimeEntry, hosted?: string) =>
      (!entry.integrationID || entry.integrationID === hosted) && owned.has(key(scope, entry.name)),
  }
}

/** One record for the whole app, so leaving and reopening Marketplace keeps what it added. */
export const ownership = createOwnership()
