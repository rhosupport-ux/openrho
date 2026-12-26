import type { Change, Part } from "./join"

/** A part the person picked. */
export type Picked = { readonly id: string; readonly name: string }

export interface DoorOptions {
  readonly bytes: Uint8Array
  readonly name: string
  readonly theme: "light" | "dark"
  /** The editor's own ground. Off here: the app has one. */
  readonly background: boolean
  /** The editor's own Save button. Off here: the file keeps itself. */
  readonly download: boolean
  /** The editor's own way to a printer. Off here: "Print" below the editor opens the person's slicer. */
  readonly printer: boolean
  /** After each finished step, and when a part is let go. */
  onChange(): void
  /** What is picked now; empty when nothing is. */
  onPick(parts: readonly Picked[]): void
  onError(message: string): void
}

/** The editor, standing in an element. */
export interface Mounted {
  readonly ready: Promise<void>
  setTheme(theme: "light" | "dark"): void
  parts(): readonly Part[]
  /** Shows changes outside the person's undo. */
  apply(changes: readonly Change[]): void
  held(): boolean
  /** The whole model as a 3MF. */
  export(): Promise<Uint8Array>
  dispose(): void
}

/** What ShapeRho's editor gives another program. */
export interface Door {
  mount(element: HTMLElement, options: DoorOptions): Mounted
  /** A file's parts, without a screen. */
  read(bytes: Uint8Array, name: string): Promise<readonly Part[]>
  /** A whole 3MF of these parts, without a screen. */
  write(parts: readonly Part[]): Promise<Uint8Array>
}
