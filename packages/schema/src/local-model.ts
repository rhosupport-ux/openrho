export * as LocalModel from "./local-model.js"

import { Schema } from "effect"
import { NonNegativeInt, PositiveInt } from "./schema.js"

/** "openrho" is OpenRho's own: llama.cpp's server, fetched by one press. */
export const RunnerID = Schema.Literals(["ollama", "lmstudio", "openrho"])

/** "well": plenty of room left. "tight": it works, with little else open. "no": this computer has too little memory. */
export const Fit = Schema.Literals(["well", "tight", "no"]).annotate({ identifier: "LocalModel.Fit" })
export type Fit = typeof Fit.Type

/** A program that runs models on this computer. */
export const Runner = Schema.Struct({
  id: RunnerID,
  name: Schema.String,
  /** Where to get it. */
  site: Schema.String,
  state: Schema.Literals(["running", "stopped", "missing"]),
  /** How many models it has. 0 while it does not run. */
  models: NonNegativeInt,
  /** OpenRho's own, while it is missing: what its download weighs. Absent when no build of it runs here. */
  bytes: Schema.optional(NonNegativeInt),
  /** OpenRho's own: what it runs on, "cpu", "cuda", "vulkan" or "metal". */
  card: Schema.optional(Schema.String),
}).annotate({ identifier: "LocalModel.Runner" })
export interface Runner extends Schema.Schema.Type<typeof Runner> {}

/** What to get, and which program gets it. */
export const Get = Schema.Struct({
  runner: RunnerID,
  /** Its name on Hugging Face, "maker/name". */
  model: Schema.String,
  /** One of its sizes, such as "Q4_K_M". */
  size: Schema.String,
}).annotate({ identifier: "LocalModel.Get" })
export interface Get extends Schema.Schema.Type<typeof Get> {}

export const Download = Schema.Struct({
  id: Schema.String,
  ...Get.fields,
  state: Schema.Literals(["running", "done", "stopped", "failed"]),
  /** Bytes here so far, and in all. */
  done: NonNegativeInt,
  total: NonNegativeInt,
  /** Seconds left at the speed so far, once that is known. */
  left: Schema.optional(NonNegativeInt),
  /** Why it failed, in words for a person. */
  reason: Schema.optional(Schema.String),
}).annotate({ identifier: "LocalModel.Download" })
export interface Download extends Schema.Schema.Type<typeof Download> {}

/** A model OpenRho's own runner has. */
export const Mine = Schema.Struct({
  /** Its name in the runner, which is its id in the list of models. */
  id: Schema.String,
  name: Schema.String,
  bytes: NonNegativeInt,
  /** The person's own file: it is forgotten, never deleted. */
  own: Schema.Boolean,
}).annotate({ identifier: "LocalModel.Mine" })
export interface Mine extends Schema.Schema.Type<typeof Mine> {}

export const State = Schema.Struct({
  /** This computer's memory in bytes. */
  memory: PositiveInt,
  runners: Schema.Array(Runner),
  downloads: Schema.Array(Download),
  mine: Schema.Array(Mine),
}).annotate({ identifier: "LocalModel.State" })
export interface State extends Schema.Schema.Type<typeof State> {}

/** A model in Hugging Face's list. */
export const Entry = Schema.Struct({
  model: Schema.String,
  name: Schema.String,
  /** Who made the model. */
  maker: Schema.String,
  /** Who made these files of it. */
  by: Schema.String,
  downloads: NonNegativeInt,
  /** Its maker wants a yes on Hugging Face's own page first. */
  locked: Schema.Boolean,
  images: Schema.Boolean,
  tools: Schema.Boolean,
  license: Schema.optional(Schema.String),
  context: Schema.optional(PositiveInt),
  /** About how big it is in the usual size. The exact sizes come with its versions. */
  bytes: Schema.optional(PositiveInt),
  fit: Schema.optional(Fit),
}).annotate({ identifier: "LocalModel.Entry" })
export interface Entry extends Schema.Schema.Type<typeof Entry> {}

/** One size a model comes in. */
export const Version = Schema.Struct({
  size: Schema.String,
  bytes: PositiveInt,
  /** How many files it is cut into. Ollama only takes one. */
  parts: PositiveInt,
  fit: Fit,
  /** The one to take on this computer. */
  best: Schema.Boolean,
}).annotate({ identifier: "LocalModel.Version" })
export interface Version extends Schema.Schema.Type<typeof Version> {}
