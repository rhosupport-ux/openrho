/**
 * The words of a button that opens another company's page, with that page's name: "Get Ollama (ollama.com)". It is read
 * from the address itself, so it is true in every language. Our own pages need no name.
 */
export function goesTo(label: string, address: string) {
  const url = URL.canParse(address) ? new URL(address) : undefined

  if (!url || !/^https?:$/.test(url.protocol)) return label
  const host = url.hostname.replace(/^www\./, "")

  return host === "rhobear.ai" || host.endsWith(".rhobear.ai") ? label : `${label} (${host})`
}
