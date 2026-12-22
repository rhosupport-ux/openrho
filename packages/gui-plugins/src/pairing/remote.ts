/**
 * The origin another device opens to reach this machine from anywhere, or undefined while the server advertises none.
 * The server itself listens over plain HTTP, so the HTTPS address among its URLs is its remote access tunnel.
 */
export function remoteAddress(urls: readonly string[]) {
  return urls.map((value) => URL.parse(value)).find((url) => url?.protocol === "https:")?.origin
}

/**
 * The local HTTP port the server listens on, which Tailscale Serve proxies; only `http://127.0.0.1` proxies, so a
 * LAN, tunnel or socket address alone has none.
 */
export function localPort(urls: readonly string[]) {
  for (const value of urls) {
    const url = URL.parse(value)

    if (url?.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost"))
      return url.port === "" ? 80 : Number(url.port)
  }

  return undefined
}

/**
 * An address the user typed for pairing, read as `opencode pair --url` reads it (`parseServerURL`): no user name,
 * password, query or fragment, and no trailing slashes. Only HTTPS, as another device reaches it from outside.
 * An empty field returns to remote access; undefined means the address can't be used.
 */
export function parseAddress(value: string): { readonly address: string | undefined } | undefined {
  const trimmed = value.trim()

  if (trimmed === "") return { address: undefined }

  const url = URL.parse(trimmed)

  if (!url || url.protocol !== "https:" || !url.hostname || url.username || url.password || url.search || url.hash)
    return undefined

  // A bare "?" or "#" leaves `search` and `hash` empty but still ends the address.
  if (trimmed.includes("?") || trimmed.includes("#")) return undefined

  return { address: url.href.replace(/\/+$/, "") }
}
