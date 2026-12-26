/**
 * What to say when a list failed because nothing usable came back. "No internet" is said only when the computer itself
 * says it is offline: our own server being down rejects the same way (a TypeError, or time run out). An answer that
 * was merely wrong gets nothing here, and the page keeps its own words.
 */
export function unreachedWords(error: Error, online = navigator.onLine) {
  if (!online) return "openrho.market.noInternet" as const

  if (error.name === "TypeError" || error.name === "TimeoutError") return "openrho.market.unreached" as const

  return undefined
}
