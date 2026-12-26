export const PICK: string
export const REACH: number
/** The light that follows the pointer over the metal of a button. The returned function takes it all away. */
export function gleam(options?: {
  root?: ParentNode
  pick?: string
  /** The app's own setting; the system's request always counts. */
  reduced?: () => boolean
}): () => void
