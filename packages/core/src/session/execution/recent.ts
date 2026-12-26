export * as SessionRecent from "./recent.js"

import { Duration } from "effect"

/** How long ago a chat may have worked, and our own restart may have been, for a start to let it go on by itself. */
export const WINDOW = Duration.minutes(5)

/** Whether something happened in the minutes before. What is unknown or in the future counts as long ago. */
export const isRecent = (at: number | undefined, now: number) =>
  at !== undefined && at <= now && now - at <= Duration.toMillis(WINDOW)
