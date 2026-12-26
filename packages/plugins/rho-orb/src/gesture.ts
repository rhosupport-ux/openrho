import { Option, Schema } from "effect"
import type { BubbleGesture, OrbGesture } from "./shared"

const Gesture = Schema.Union([
  Schema.Struct({ type: Schema.Literals(["ready", "grab", "drop", "talk", "open", "off"]) }),
  Schema.Struct({ type: Schema.Literal("drag"), dx: Schema.Finite, dy: Schema.Finite }),
  Schema.Struct({ type: Schema.Literal("throw"), vx: Schema.Finite, vy: Schema.Finite }),
])

const Bubble = Schema.Union([
  Schema.Struct({ type: Schema.Literals(["ready", "close"]) }),
  Schema.Struct({ type: Schema.Literal("open"), id: Schema.String }),
  Schema.Struct({ type: Schema.Literal("height"), height: Schema.Finite }),
])

const decodeBubble = Schema.decodeUnknownOption(Bubble)

/** Reads what the bubble's page sent; undefined when it is not one of its gestures. */
export const readBubble = (input: unknown): BubbleGesture | undefined => Option.getOrUndefined(decodeBubble(input))

const decode = Schema.decodeUnknownOption(Gesture)

/** Reads what the orb's page sent; undefined when it is not one of its gestures. */
export const readGesture = (input: unknown): OrbGesture | undefined => Option.getOrUndefined(decode(input))
