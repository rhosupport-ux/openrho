export * as MachineMemory from "./machine-memory.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, PositiveInt } from "./schema.js"

const GIGABYTE = 1024 ** 3

/** Under this many bytes left memory is short: a fifth of it, and 4 GB at most. */
export const shortUnder = (total: number) => Math.min(total * 0.2, 4 * GIGABYTE)

/** Under this many no timer and no helper agent starts by itself: a tenth of the memory, and 2 GB at most. */
export const fullUnder = (total: number) => Math.min(total * 0.1, 2 * GIGABYTE)

/** One chat's own programs on this computer, as far as the system tells. */
export const Chat = Schema.Struct({
  /** The chat. */
  id: Schema.String,
  /** What the chat is called. */
  title: optional(Schema.String),
  /** Bytes its own programs hold now. 0 when this system does not tell which programs are whose. */
  bytes: NonNegativeInt,
}).annotate({ identifier: "MachineMemory.Chat" })
export interface Chat extends Schema.Schema.Type<typeof Chat> {}

/** What the engine let go of by itself because memory was short: tool servers and folders nobody used. */
export const LetGo = Schema.Struct({
  /** When, in milliseconds since the Unix epoch. */
  at: Schema.Finite,
  helpers: PositiveInt,
  /** Bytes left once they had gone. */
  available: NonNegativeInt,
}).annotate({ identifier: "MachineMemory.LetGo" })
export interface LetGo extends Schema.Schema.Type<typeof LetGo> {}

/** This computer's memory, and what the chats working on it hold. */
export const State = Schema.Struct({
  /** All of it, in bytes. */
  total: PositiveInt,
  /**
   * What the system says it can still give out: MemAvailable on Linux, free plus inactive and purgeable pages on macOS,
   * free physical memory on Windows.
   */
  available: NonNegativeInt,
  /** How many chats are working right now. */
  working: NonNegativeInt,
  /** Each chat whose own programs this computer could name, the largest first. */
  chats: Schema.Array(Chat),
  /** The last time the engine let go of something. */
  letGo: optional(LetGo),
}).annotate({ identifier: "MachineMemory.State" })
export interface State extends Schema.Schema.Type<typeof State> {}
