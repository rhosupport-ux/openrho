export type Revision = {
  readonly id: string
  readonly projectKey: string
  readonly started: number
  readonly updated: number
}

export type Session = Revision & {
  readonly project: string
  readonly topic: string
  readonly turns: ReadonlyArray<{
    readonly role: "user" | "assistant"
    readonly at: number
    readonly text: string
    readonly tools?: readonly string[]
  }>
}

export type Query = { query: string; limit?: number; project?: string; harness?: string }
export type Read = { note: string; offset?: number; limit?: number }
export type Handoffs = { project?: string; limit?: number; status?: string }
