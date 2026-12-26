import { MemoryDisk } from "@openrho/schema/memory-disk"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError } from "../errors.js"

const errors = [ForbiddenError] as const

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.memoryDisk.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/** `memoryDisk.*` in the `server.experimental` group: this computer's memory and disk, which no paired device may read. */
export const MemoryDiskEndpoints = [
  HttpApiEndpoint.get("memoryDisk.state", "/api/experimental/memory-disk", {
    success: MemoryDisk.State,
    error: errors,
  }).annotateMerge(
    about(
      "state",
      "Read memory and disk",
      "This computer's memory and the disk OpenRho keeps its data on, the memory the engine holds, the models running now, and the downloaded models that no chat used for 30 days and that Ollama would fetch again.",
    ),
  ),
  HttpApiEndpoint.get("memoryDisk.place", "/api/experimental/memory-disk/place", {
    query: Schema.Struct({ id: MemoryDisk.PlaceID }),
    success: MemoryDisk.Place,
    error: errors,
  }).annotateMerge(
    about(
      "place",
      "Measure one place",
      "How much folder copies, models, downloads and caches, or logs take. Counted when asked, so a big folder answers later than a small one.",
    ),
  ),
  HttpApiEndpoint.post("memoryDisk.processes", "/api/experimental/memory-disk/processes", {
    payload: MemoryDisk.Pids,
    success: Schema.Array(MemoryDisk.Process),
    error: errors,
  }).annotateMerge(
    about("processes", "Measure processes", "What each of these processes holds right now, in bytes."),
  ),
  HttpApiEndpoint.post("memoryDisk.clear", "/api/experimental/memory-disk/clear", {
    payload: MemoryDisk.Clear,
    success: HttpApiSchema.NoContent,
    error: [...errors, InvalidRequestError],
  }).annotateMerge(
    about(
      "clear",
      "Clear something safe",
      "Empties the caches, which come back by themselves, or takes away one downloaded model. It does not download again by itself: a chat has to download it again.",
    ),
  ),
  HttpApiEndpoint.get("memoryDisk.copies.read", "/api/experimental/memory-disk/copies", {
    success: MemoryDisk.Copies,
    error: errors,
  }).annotateMerge(
    about("copies.read", "Read the folder-copy switch", "Whether old folder copies go by themselves, and what its last look did."),
  ),
  HttpApiEndpoint.put("memoryDisk.copies.update", "/api/experimental/memory-disk/copies", {
    payload: Schema.Struct({ enabled: Schema.Boolean }),
    success: MemoryDisk.Copies,
    error: errors,
  }).annotateMerge(about("copies.update", "Turn it on or off", "Off until a person turns it on.")),
  HttpApiEndpoint.post("memoryDisk.copies.run", "/api/experimental/memory-disk/copies/run", {
    payload: Schema.Struct({ inUse: Schema.Array(Schema.String), force: Schema.optional(Schema.Boolean) }),
    success: MemoryDisk.Copies,
    error: errors,
  }).annotateMerge(
    about(
      "copies.run",
      "Look now",
      "Checks every folder copy once and removes the ones that are clean, on the remote, and left alone. A look a person asks for (`force`) runs at once; the app's own look runs at most once a day. `inUse` names the folders chats have open in this window.",
    ),
  ),
] as const
