const oldPrefix = "opencode"

/**
 * What a browser kept under the earlier names moves to ours, one key at a time: a browser holds little, so both at
 * once may not fit. A key that cannot be written goes back. Nothing is done until the rename has run.
 */
export function carryBrowserStorage(
  storage: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">,
  prefix: string,
) {
  if (prefix === oldPrefix) return

  try {
    Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key): key is string => !!key && /^opencode[.-]/.test(key))
      .forEach((key) => move(storage, key, prefix + key.slice(oldPrefix.length)))
  } catch {
    // Storage that cannot be read is left as it is; the app opens.
  }
}

function move(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, from: string, to: string) {
  const value = storage.getItem(from)

  if (value === null) return
  const taken = storage.getItem(to) !== null
  storage.removeItem(from)

  if (taken) return

  try {
    storage.setItem(to, value)
  } catch {
    storage.setItem(from, value)
  }
}
