import { FolderCopies } from "@openrho/core/rho/folder-copies"
import { MemoryDisk } from "@openrho/core/rho/memory-disk"
import { ForbiddenError, InvalidRequestError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { PairedDevices } from "../paired-devices"

/** `memoryDisk.*` in the `server.experimental` group. A phone or another paired device gets no process names, no paths and
 * no disk: only this computer asks. */
export const makeMemoryDisk = Effect.gen(function* () {
  const memoryDisk = yield* MemoryDisk.Service
  const copies = yield* FolderCopies.Service

  const here = <A, E, R>(work: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      if (yield* PairedDevices.Current) return yield* new ForbiddenError({ message: "Only the computer itself can do this" })
      return yield* work
    })

  return {
    state: () => here(memoryDisk.state()),
    place: (id: Parameters<MemoryDisk.Interface["place"]>[0]) => here(memoryDisk.place(id)),
    processes: (pids: readonly number[]) => here(memoryDisk.processes(pids)),
    clear: (input: Parameters<MemoryDisk.Interface["clear"]>[0]) =>
      here(
        memoryDisk.clear(input).pipe(
          Effect.asVoid,
          Effect.mapError((error) => new InvalidRequestError({ message: error.message })),
        ),
      ),
    copies: () => here(copies.read()),
    update: (enabled: boolean) => here(copies.enable(enabled)),
    run: (input: { readonly inUse: readonly string[]; readonly force?: boolean }) => here(copies.sweep(input)),
  }
})
