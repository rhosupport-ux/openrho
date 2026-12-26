/** The person's connectors as one chat has them (core/rho/chat.ts, `choices`). */
export type ChatConnectors = {
  readonly connectors: readonly {
    readonly server: string
    readonly name: string
    readonly does?: string
    readonly connected: boolean
    readonly on: boolean
    readonly tokens: number
  }[]
  /** Above this the chat looks its tools up, and looking up costs `finding` instead. */
  readonly most: number
  readonly finding: number
}

/** What the connectors that are on add to every answer, in tokens. */
export function costOf(chat: ChatConnectors) {
  const sum = chat.connectors.reduce((total, item) => total + (item.on && item.connected ? item.tokens : 0), 0)

  return sum > chat.most ? chat.finding : sum
}

/** The same list with one connector turned on or off, shown before the engine has answered. */
export const turned = (chat: ChatConnectors, server: string, on: boolean): ChatConnectors => ({
  ...chat,
  connectors: chat.connectors.map((item) => (item.server === server ? { ...item, on } : item)),
})

/** A number a person takes in at once: 293 is about 290, 1,239 about 1,200. */
export const about = (tokens: number) => {
  const step = tokens >= 1000 ? 100 : 10

  return Math.max(step, Math.round(tokens / step) * step)
}
