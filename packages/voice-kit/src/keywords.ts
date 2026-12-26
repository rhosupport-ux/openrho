/**
 * The words that wake the ear, written the way the keyword model reads them. A keyword file line is the model's own
 * tokens, a space between each, then `@` and one word to call it by. Nothing here runs Python: the tokens are in
 * kws.json and the model's token list says whether they exist.
 */
export type Keyword = { readonly display: string; readonly tokens: readonly string[] }

/** The model's token list, one token and its id per line. Lines that are not one are skipped. */
export function parseTokens(text: string): Map<string, number> {
  const table = new Map<string, number>()

  for (const line of text.split(/\r?\n/)) {
    const match = /^(\S+)\s+(\d+)\s*$/.exec(line)

    if (match) table.set(match[1]!, Number(match[2]))
  }

  return table
}

/** The lines of a sherpa-onnx keywords file, checked against the model's own token list. */
export function keywordLines(tokens: ReadonlyMap<string, number>, keywords: readonly Keyword[]): string[] {
  if (!keywords.length) throw new Error("The ear needs at least one keyword.")

  return keywords.map((keyword) => {
    if (!/^[A-Za-z0-9_]+$/.test(keyword.display))
      throw new Error(`The keyword "${keyword.display}" needs one word after @, with no spaces.`)
    if (!keyword.tokens.length) throw new Error(`The keyword "${keyword.display}" has no tokens.`)

    const unknown = keyword.tokens.filter((token) => !tokens.has(token))

    if (unknown.length)
      throw new Error(`The keyword "${keyword.display}" uses tokens this model does not have: ${unknown.join(", ")}`)

    return `${keyword.tokens.join(" ")} @${keyword.display}`
  })
}

/** The whole keywords file, ending in a newline. */
export const keywordsText = (tokens: ReadonlyMap<string, number>, keywords: readonly Keyword[]): string =>
  `${keywordLines(tokens, keywords).join("\n")}\n`
