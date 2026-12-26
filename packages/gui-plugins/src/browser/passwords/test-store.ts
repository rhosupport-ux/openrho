// A password store without a computer's safe, for tests: sealed by a fixed key, kept in memory.
import { createPasswordStore, type Safe } from "./store"

const turn = (bytes: Uint8Array) => bytes.map((byte) => byte ^ 0x5a)

export const testSafe: Safe = {
  available: async () => true,
  seal: async (text) => turn(new TextEncoder().encode(text)),
  open: async (sealed) => new TextDecoder("utf-8", { fatal: true }).decode(turn(sealed)),
}

export function createTestPasswords(over: Partial<Safe> = {}, disk: { value?: Uint8Array } = {}) {
  const seen = { changes: 0, writes: 0 }

  const store = createPasswordStore({
    safe: { ...testSafe, ...over },
    file: {
      read: async () => disk.value,
      write: async (sealed) => {
        seen.writes++
        disk.value = sealed
      },
      remove: async () => void (disk.value = undefined),
    },
    passkeysHere: false,
    changed: () => void seen.changes++,
  })

  return { store, disk, seen }
}
