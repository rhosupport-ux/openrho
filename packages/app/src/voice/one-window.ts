/** The one method of the platform's lock manager that is used. */
type Locks = {
  request(name: string, options: { signal: AbortSignal }, run: () => Promise<void>): Promise<void>
}

/**
 * Calls `mine` in one window only, however many are open: the others wait and take over in turn. Returns the release.
 */
export function oneWindow(name: string, mine: () => void, locks: Locks | undefined = globalThis.navigator?.locks) {
  if (!locks) {
    mine()

    return () => {}
  }

  const waiting = new AbortController()
  let release = () => {}

  const held = new Promise<void>((resolve) => {
    release = resolve
  })

  void locks
    .request(name, { signal: waiting.signal }, () => {
      mine()

      return held
    })
    // Aborted while still waiting: this window never had it.
    .catch(() => undefined)

  return () => {
    waiting.abort()
    release()
  }
}
