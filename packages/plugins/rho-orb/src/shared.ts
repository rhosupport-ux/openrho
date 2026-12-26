export type OrbPhase = "idle" | "listening" | "thinking" | "speaking"

// The orb window's own small bridge: it shows a state and sends gestures, and can ask for nothing else.
export const LookChannel = "rho-orb:look"

export const GestureChannel = "rho-orb:gesture"

export type OrbLook = { phase: OrbPhase; level: number; visible: boolean; label: string }

export type OrbGesture =
  | { type: "ready" | "grab" | "drop" | "talk" | "open" | "off" }
  /** How far the pointer went since the grab. */
  | { type: "drag"; dx: number; dy: number }
  /** Let go while moving, in pixels a second. */
  | { type: "throw"; vx: number; vy: number }

/** The bubble's window has a bridge of its own, just as small. */
export const NoteChannel = "rho-orb:note"

export const BubbleChannel = "rho-orb:bubble"

/** One thing Rho says: what happened, to which chat, and what it asks. Empty words are left out. */
export type OrbNote = {
  readonly id: string
  readonly title: string
  readonly message: string
  readonly detail: string
  readonly asks: boolean
}

export type BubbleLook = {
  readonly note: OrbNote
  /** "2 more", or nothing. */
  readonly more: string
  readonly side: "left" | "right"
  readonly close: string
}

export type BubbleGesture =
  | { type: "ready" | "close" }
  /** Which note the person saw when they clicked: a newer one may be on its way to the page. */
  | { type: "open"; id: string }
  /** The height its words need. */
  | { type: "height"; height: number }

export type BubbleBridge = {
  onNote(listener: (look: BubbleLook) => void): void
  gesture(gesture: BubbleGesture): void
}

export type OrbBridge = { onLook(listener: (look: OrbLook) => void): void; gesture(gesture: OrbGesture): void }
