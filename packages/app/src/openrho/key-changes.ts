import { createSignal } from "solid-js"

// Counts the keys revoked outside any panel (a key nobody saw, revoked later), so whatever shows the account's keys,
// the API panel's list and the sidebar's count, reads them again.
const [keysRevoked, setKeysRevoked] = createSignal(0)

export { keysRevoked }

export function keyRevoked() {
  setKeysRevoked((count) => count + 1)
}
