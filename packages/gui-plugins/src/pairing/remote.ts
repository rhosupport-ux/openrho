/**
 * The local HTTP port the server listens on, which Tailscale Serve proxies; only `http://127.0.0.1` proxies, so a
 * LAN or socket address alone has none.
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
 * An address the user typed for pairing, read as `openrho pair --url` reads it (`parseServerURL`): no user name,
 * password, query or fragment, and no trailing slashes. Only HTTPS, as another device reaches it from outside.
 * An empty field forgets the address; undefined means the address can't be used.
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
