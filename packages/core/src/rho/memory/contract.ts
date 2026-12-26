export type Revision = {
  readonly id: string
  readonly projectKey: string
  readonly started: number
  readonly updated: number
}

export type Session = Revision & {
  readonly project: string
  readonly topic: string
  /** The agents that were in it, each by its id, Rho as "". Without them it is Rho's. */
  readonly owners?: readonly string[]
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

/** A folder or repo of the person's own that Rho may look things up in. It is read, never changed. */
export type Folder = {
  readonly path: string
  readonly name: string
  readonly repo: boolean
  /** Files with words in them, and how many of those are read so far. */
  readonly files: number
  readonly done: number
  readonly readAt: number | null
}

export type File = {
  /** Its path inside the folder, with forward slashes. */
  readonly path: string
  /** Changes when the file does. */
  readonly stamp: string
  readonly at: number
  readonly text: string
}
