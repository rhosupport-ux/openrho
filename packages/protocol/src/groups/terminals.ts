import { Pty } from "@openrho/schema/pty"
import { NonNegativeInt } from "@openrho/schema/schema"
import { Terminals } from "@openrho/schema/terminals"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiSchema, OpenApi } from "effect/http-api"
import {
  ServiceUnavailableError,
  TerminalBusyError,
  TerminalConflictError,
  TerminalNotFoundError,
  TerminalRequestError,
  TerminalsOffError,
} from "../errors.js"

export const StreamQuery = Schema.Struct({
  after: Schema.NumberFromString.pipe(Schema.decodeTo(NonNegativeInt), Schema.optional).annotateKey({
    description: "The place up to which the viewer has drawn. Left out: the whole screen comes first, as a reset.",
  }),
  viewer: Schema.NonEmptyString.annotateKey({
    description: "The viewer's own random word for this open screen, the same in input and resize.",
  }),
}).annotate({ identifier: "Terminals.StreamQuery" })
export type StreamQuery = typeof StreamQuery.Type

export const StopPayload = Schema.Struct({
  end: Schema.optional(Schema.Boolean).annotateKey({ description: "Ends the tmux window as well, with its program" }),
}).annotate({ identifier: "Terminals.StopInput" })
export type StopPayload = typeof StopPayload.Type

const errors = [
  TerminalsOffError,
  TerminalNotFoundError,
  TerminalConflictError,
  TerminalRequestError,
  TerminalBusyError,
  ServiceUnavailableError,
] as const
const listErrors = [TerminalsOffError, ServiceUnavailableError] as const
const params = { id: Pty.ID }
const about = (id: string, summary: string) =>
  OpenApi.annotations({
    identifier: `experimental.terminals.${id}`,
    summary,
    description: `${summary}. Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** Lives in the `server.experimental` group (see `groups/experimental.ts`). */
export const TerminalsEndpoints = [
  HttpApiEndpoint.get("terminals.list", "/api/experimental/terminals", {
    success: Schema.Struct({ data: Terminals.List }),
    error: listErrors,
  }).annotateMerge(about("list", "The person's own terminals and tmux windows on this computer")),
  HttpApiEndpoint.post("terminals.open", "/api/experimental/terminals/open", {
    payload: Terminals.OpenInput,
    success: Schema.Struct({ data: Terminals.Tile }),
    error: errors,
  }).annotateMerge(about("open", "Open a terminal by name, tmux window or command; the same one again if it is open")),
  HttpApiEndpoint.get("terminals.stream", "/api/experimental/terminals/:id/stream", {
    params,
    query: StreamQuery,
    success: HttpApiSchema.StreamSse({ data: Terminals.StreamEvent }),
    error: errors,
  }).annotateMerge(about("stream", "One terminal's output from a given place on, with its size and its sign")),
  HttpApiEndpoint.post("terminals.input", "/api/experimental/terminals/:id/input", {
    params,
    payload: Terminals.TypeInput,
    success: HttpApiSchema.NoContent,
    error: errors,
  }).annotateMerge(about("input", "Type into a terminal, once per number")),
  HttpApiEndpoint.post("terminals.resize", "/api/experimental/terminals/:id/resize", {
    params,
    payload: Terminals.ResizeInput,
    success: HttpApiSchema.NoContent,
    error: errors,
  }).annotateMerge(about("resize", "Give a terminal this viewer's size")),
  HttpApiEndpoint.post("terminals.stop", "/api/experimental/terminals/:id/stop", {
    params,
    payload: StopPayload,
    success: HttpApiSchema.NoContent,
    error: errors,
  }).annotateMerge(about("stop", "Let go of a terminal; a tmux window goes on unless `end` is set")),
  HttpApiEndpoint.get("terminals.names", "/api/experimental/terminals/names", {
    success: Schema.Struct({ data: Schema.Array(Terminals.Named) }),
    error: listErrors,
  }).annotateMerge(about("names", "The short names of this computer")),
  HttpApiEndpoint.put("terminals.name.set", "/api/experimental/terminals/names/:name", {
    params: { name: Terminals.Name },
    payload: Terminals.Target,
    success: Schema.Struct({ data: Terminals.Named }),
    error: [...listErrors, TerminalRequestError],
  }).annotateMerge(about("name.set", "Give a terminal a short name")),
  HttpApiEndpoint.delete("terminals.name.remove", "/api/experimental/terminals/names/:name", {
    params: { name: Terminals.Name },
    success: HttpApiSchema.NoContent,
    error: listErrors,
  }).annotateMerge(about("name.remove", "Forget a short name; its terminal goes on")),
] as const
