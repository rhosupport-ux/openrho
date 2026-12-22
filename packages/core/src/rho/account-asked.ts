const listeners = new Set<() => void>()

/** The person's screen asked for the account: whatever is shown from it (models, prices, credit) is read again. */
export function accountAsked() {
  for (const run of listeners) run()
}

/** Runs `run` each time the account is asked for; returns how to stop. */
export function onAccountAsked(run: () => void) {
  listeners.add(run)
  return () => void listeners.delete(run)
}
