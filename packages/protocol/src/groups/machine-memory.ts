import { MachineMemory } from "@openrho/schema/machine-memory"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError } from "../errors.js"

const errors = [ForbiddenError, InvalidRequestError] as const

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.machineMemory.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

/**
 * How much memory this computer has left, and what each chat working on it holds. Only the computer itself may ask:
 * a paired phone gets numbers about itself, never the programs and paths of the computer it is paired with.
 */
export const MachineMemoryGroup = HttpApiGroup.make("server.machineMemory").add(
  HttpApiEndpoint.get("machineMemory.get", "/api/experimental/machine-memory", {
    success: MachineMemory.State,
    error: errors,
  }).annotateMerge(
    about(
      "get",
      "Read this computer's memory",
      "All of it, what it can still give out, and the programs each chat working now holds.",
    ),
  ),
)
