import path from "node:path"
import { Effect, FileSystem } from "effect"

export type PlacedCli = { readonly path: string; readonly how: "moved" | "copied" | "reused" }

/** Puts the bundled CLI where it runs: moved if it can be, which takes no time and no space, and otherwise copied. */
export const placeCli = Effect.fn("DesktopCli.place")(function* (input: {
  readonly bundled: string
  readonly moved?: string
  readonly copied: string
}) {
  const fs = yield* FileSystem.FileSystem
  const exists = (file: string) => fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  const { moved, copied, bundled } = input

  if (moved && (yield* exists(bundled))) {
    // Also over the same version from an earlier install, so installing again repairs it. Windows refuses while it runs.
    const failed = yield* fs.makeDirectory(path.dirname(moved), { recursive: true }).pipe(
      Effect.andThen(fs.rename(bundled, moved)),
      Effect.as(undefined),
      Effect.catch((error) => Effect.succeed(error)),
    )

    if (!failed) return { path: moved, how: "moved" } satisfies PlacedCli
    yield* Effect.logWarning("v2 CLI executable not moved", { path: moved, error: failed })
  }

  if (moved && (yield* exists(moved))) return { path: moved, how: "reused" } satisfies PlacedCli

  if (yield* exists(copied)) return { path: copied, how: "reused" } satisfies PlacedCli

  const temp = copied + `.${process.pid}.tmp`
  yield* fs.makeDirectory(path.dirname(copied), { recursive: true })
  yield* fs.copyFile(bundled, temp)

  if (process.platform !== "win32") yield* fs.chmod(temp, 0o755)
  yield* fs
    .rename(temp, copied)
    .pipe(Effect.catch((error) => fs.remove(temp, { force: true }).pipe(Effect.andThen(Effect.fail(error)))))

  return { path: copied, how: "copied" } satisfies PlacedCli
})

/**
 * Lays the package's own secret-tool (Linux) beside the engine that runs, where the engine looks when the computer has
 * none (core/src/rho/credential-vault.ts). A copy, because an AppImage's files are gone once it closes and the engine stays.
 */
export const placeSecretTool = Effect.fn("DesktopCli.placeSecretTool")(function* (resources: string, engine: string) {
  const fs = yield* FileSystem.FileSystem
  const from = path.join(resources, "linux-secret")
  const to = path.join(engine, "linux-secret")

  if (!(yield* fs.exists(from)) || (yield* fs.exists(to))) return

  const temp = `${to}.${process.pid}.tmp`
  yield* fs.makeDirectory(engine, { recursive: true })
  yield* fs.copy(from, temp, { overwrite: true })
  yield* fs.chmod(path.join(temp, "secret-tool"), 0o755)
  yield* fs.rename(temp, to)
})
