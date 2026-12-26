import type { ServerRef } from "@openrho/plugin/gui"
import type { TerminalModel } from "./model"
import type { TerminalQuoteTarget } from "./quote"

export type TerminalProps = {
  ptyID: string
  server: ServerRef
  ghostty: TerminalModel["ghostty"]
  quote?: TerminalQuoteTarget
  autoFocus?: boolean
  onAutoFocus?: () => void
  onSubmit?: () => void
  /** The connection failed or closed; the pane shows why and stays until it unmounts. */
  onFailure?: () => void
  class?: string
  /**
   * Black whatever the theme, with the letters up to the edge: for a page that is nothing but terminals. That page also
   * says itself what became of the connection, so nothing is laid over the last screen.
   */
  black?: boolean
}
