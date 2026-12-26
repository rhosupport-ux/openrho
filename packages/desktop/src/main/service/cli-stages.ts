import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { Effect, FileSystem, Path } from "effect"
import { commandLinkFolder } from "./command-link"
import { otherUsers, replaced } from "./engine-place"

const exec = promisify(execFile)

/** Whether a program from this folder runs. Windows needs no question: it does not delete a running program. */
const runs = (directory: string) =>
  process.platform === "win32"
    ? Promise.resolve(false)
    : exec("ps", ["-axo", "args="], { maxBuffer: 16 * 1024 * 1024 }).then(
        ({ stdout }) => stdout.split("\n").some((line) => line.startsWith(`${directory}/`)),
        () => true,
      )

// Each version and architecture stages its own copy of the CLI, and only the current one (plus any adopted
// beta server still running) is kept: a downgrade stages its copy anew. Windows refuses to delete an executable
// that has not exited yet, so a failed removal is logged and retried on the next launch. In the folder shared with other
// programs, an engine goes only when nothing runs it and the current one is good for all of them.
export const cleanStages = Effect.fn("DesktopCli.cleanStages")(function* (
  binary: string,
  options?: {
    readonly keep?: ReadonlyArray<string>
    /** Every directory that may hold stages; by default only the one `binary` is in. */
    readonly roots?: ReadonlyArray<string>
    /** The folder other programs use too, and the app that asks. */
    readonly shared?: string
    readonly app?: string
  },
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const current = path.dirname(binary)
  const keep = new Set(options?.keep)
  const others = options?.shared ? yield* otherUsers(options.shared, options.app ?? "") : []
  const roots = [...(options?.roots ?? [path.dirname(current)]), ...(options?.shared ? [options.shared] : [])]
  yield* Effect.forEach(
    new Set(roots),
    Effect.fnUntraced(function* (root) {
      // A stage directory of another kind (copies or moves) that was never made has nothing to clean.
      const entries = yield* fs.readDirectory(root).pipe(Effect.orElseSucceed((): string[] => []))
      const shared = root === options?.shared
      yield* Effect.forEach(
        entries,
        Effect.fnUntraced(function* (entry) {
          const target = path.join(root, entry)

          // Outside the directory in use, a stage of the current version is a second copy.
          if (target === current || (keep.has(entry) && entry !== path.basename(current))) return

          // `users` notes who uses the folder; the command link's folder (bin) is not a stage either.
          if (shared && (entry === "users" || entry === commandLinkFolder)) return

          if (shared && !replaced({ stage: entry, current: path.basename(current), others })) return

          if (shared && others.length > 0 && (yield* Effect.promise(() => runs(target)))) return
          const stat = yield* fs.stat(target).pipe(Effect.orElseSucceed(() => undefined))

          if (stat?.type !== "Directory") return
          // The program first: if it runs, Windows refuses here and the folder stays whole.
          yield* fs.remove(path.join(target, path.basename(binary)), { force: true }).pipe(
            Effect.andThen(fs.remove(target, { recursive: true, force: true })),
            Effect.catch((error) => Effect.logError("failed to clean staged v2 CLI", { path: target, error })),
          )
        }),
        { concurrency: "unbounded" },
      )
    }),
    { discard: true },
  )
})
