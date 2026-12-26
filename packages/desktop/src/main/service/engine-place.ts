import path from "node:path"
import { Effect, FileSystem, Option, Schema } from "effect"
import { older } from "@openrho/client/service-version"
import { stageName } from "./cli-version"

/**
 * The engine (openrho-cli) lies in one folder that every program of ours on this computer uses, so a second program
 * does not bring it again:
 *
 *   ai.rhobear.engine/<version>-<arch>/openrho-cli   never changed once it is there
 *   ai.rhobear.engine/users/<app id>.json            who uses the folder; each program writes only its own
 *   ai.rhobear.engine/users/<app id>.path            the same program path as UTF-16, for the Windows uninstaller
 *
 * On Windows it lies beside the install directory, not in it: the service outlives the app, and Windows cannot replace
 * a running program during an update. The uninstaller knows this layout too (resources/windows/installer.nsh).
 */
const FOLDER = "ai.rhobear.engine"

export type EnginePlace = {
  readonly root: string
  /** The bundled file may leave the app: not on a Mac, where the app's signature covers it, nor in a system package. */
  readonly moves: boolean
}

export function enginePlace(input: {
  readonly platform: NodeJS.Platform
  readonly packaged: boolean
  readonly executable: string
  readonly appID: string
  readonly home: string
}): EnginePlace | undefined {
  if (!input.packaged) return undefined

  if (input.platform === "darwin")
    return { root: path.posix.join(input.home, "Library/Application Support", FOLDER), moves: false }

  if (input.platform !== "win32") return { root: path.posix.join(input.home, ".local/share", FOLDER), moves: false }

  // The installer names its directory after the app id; an unpacked build keeps its files.
  const directory = path.win32.dirname(input.executable)

  if (path.win32.basename(directory) !== input.appID) return undefined

  return { root: path.win32.join(path.win32.dirname(directory), FOLDER), moves: true }
}

const User = Schema.Struct({
  app: Schema.String,
  /** The oldest engine this program works with. */
  needs: Schema.String,
  program: Schema.String,
  /** Engines this program brought or whose signature it checked: folder name to size and time of the file. */
  checked: Schema.Record(Schema.String, Schema.String),
})

export type User = typeof User.Type

const decodeUser = Schema.decodeUnknownOption(Schema.fromJsonString(User))

const userFile = (root: string, app: string) => path.join(root, "users", `${app}.json`)

export const readUser = Effect.fn("EnginePlace.readUser")(function* (root: string, app: string) {
  const fs = yield* FileSystem.FileSystem

  return yield* fs.readFileString(userFile(root, app)).pipe(
    Effect.map((text) => Option.getOrUndefined(decodeUser(text))),
    Effect.orElseSucceed(() => undefined),
  )
})

export const writeUser = Effect.fn("EnginePlace.writeUser")(function* (root: string, user: User) {
  const fs = yield* FileSystem.FileSystem
  const file = userFile(root, user.app)
  const text = JSON.stringify(user, undefined, 2) + "\n"

  if ((yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""))) === text) return
  yield* fs.makeDirectory(path.dirname(file), { recursive: true })
  yield* fs.writeFile(file.replace(/\.json$/, ".path"), Buffer.from(user.program, "utf16le"))
  const temp = `${file}.${process.pid}.tmp`
  yield* fs.writeFileString(temp, text)
  yield* fs.rename(temp, file)
})

/** The other programs that use the folder. One whose program is gone from the disk no longer counts. */
export const otherUsers = Effect.fn("EnginePlace.otherUsers")(function* (root: string, app: string) {
  const fs = yield* FileSystem.FileSystem
  const files = yield* fs.readDirectory(path.join(root, "users")).pipe(Effect.orElseSucceed((): string[] => []))
  const users: User[] = []

  for (const file of files) {
    if (!file.endsWith(".json") || file === `${app}.json`) continue
    const user = yield* readUser(root, file.slice(0, -".json".length))

    if (user && (yield* fs.exists(user.program).pipe(Effect.orElseSucceed(() => false)))) users.push(user)
  }

  return users
})

/** What a file is known by between two starts; a swapped file is checked again. */
export const identity = Effect.fn("EnginePlace.identity")(function* (file: string) {
  const fs = yield* FileSystem.FileSystem

  return yield* fs.stat(file).pipe(
    Effect.map((stat) => `${stat.size}:${Option.getOrUndefined(stat.mtime)?.getTime() ?? ""}`),
    Effect.orElseSucceed(() => undefined),
  )
})

/**
 * Notes the engine this app is about to put in the folder as its own. Before the move, which keeps size and time: an app
 * that is closed during its first minutes would otherwise meet its own engine as a stranger's at the next start.
 */
export const noteOwn = Effect.fn("EnginePlace.noteOwn")(function* (
  root: string,
  input: Pick<User, "app" | "needs" | "program"> & { readonly bundled: string; readonly stage: string },
) {
  const now = yield* identity(input.bundled)

  if (now === undefined) return
  const { app, needs, program } = input
  const before = (yield* readUser(root, app))?.checked ?? {}
  yield* writeUser(root, { app, needs, program, checked: { ...before, [input.stage]: now } })
})

const release = (stage: string, arch: string) => {
  const version = stage.endsWith(`-${arch}`) ? stage.slice(0, -arch.length - 1) : ""

  return /^\d+\.\d+\.\d+$/.test(version) ? version : undefined
}

export type Engine = { readonly version: string; readonly path: string }

/**
 * The engine to start. A newer one that another installed program brought is used once its signature proves it is ours;
 * it serves this app too. Alone, or when nothing newer is good, it is the app's own: somebody who puts an older OpenRho
 * back gets the older engine with it.
 */
export const chooseEngine = Effect.fn("EnginePlace.choose")(function* (input: {
  readonly root: string
  readonly app: string
  readonly program: string
  /** The version the app came with, which is also the oldest it works with. */
  readonly version: string
  /** Its file, unless it is missing; `trusted` when it came out of the app just now. */
  readonly own?: { readonly path: string; readonly trusted: boolean }
  readonly executable: string
  readonly signed: (file: string) => Promise<boolean>
  readonly arch?: string
}) {
  const fs = yield* FileSystem.FileSystem
  const arch = input.arch ?? process.arch
  const { root, version, own } = input
  const before = (yield* readUser(root, input.app))?.checked ?? {}
  const checked: Record<string, string> = {}

  const good = Effect.fnUntraced(function* (stage: string, file: string, trusted: boolean) {
    const now = yield* identity(file)

    if (now === undefined) return false

    if (!trusted && before[stage] !== now && !(yield* Effect.promise(() => input.signed(file)))) {
      yield* Effect.logWarning("engine not used: it is not signed by us", { path: file })

      return false
    }

    checked[stage] = now

    return true
  })

  const others = yield* otherUsers(root, input.app)
  const stages = yield* fs.readDirectory(root).pipe(Effect.orElseSucceed((): string[] => []))

  const inPlace = stages
    .flatMap((stage) => {
      const found = release(stage, arch)

      return found ? [{ stage, version: found, path: path.join(root, stage, input.executable) }] : []
    })
    .toSorted((a, b) => (older(a.version, b.version) ? 1 : -1))

  const pick = Effect.gen(function* () {
    if (others.length > 0)
      for (const engine of inPlace)
        if (older(version, engine.version) && (yield* good(engine.stage, engine.path, false))) return engine

    if (own && (yield* good(stageName(version, arch), own.path, own.trusted))) return { version, path: own.path }

    // The app came without an engine, or its own is damaged: any good one that is not too old.
    for (const engine of inPlace)
      if (
        !older(engine.version, version) &&
        engine.path !== own?.path &&
        (yield* good(engine.stage, engine.path, false))
      )
        return engine

    return undefined
  })

  const engine = yield* pick
  yield* writeUser(root, { app: input.app, needs: version, program: input.program, checked }).pipe(
    Effect.catch((error) => Effect.logWarning("could not note the use of the engine folder", { error })),
  )

  return engine && ({ version: engine.version, path: engine.path } satisfies Engine)
})

/** Whether `stage` may be deleted when other programs use the folder too: `current` replaces it for all of them. */
export function replaced(input: {
  readonly stage: string
  readonly current: string
  readonly others: readonly User[]
  readonly arch?: string
}) {
  const arch = input.arch ?? process.arch

  if (input.others.length === 0) return true
  const [stage, current] = [release(input.stage, arch), release(input.current, arch)]

  if (!stage || !current || !older(stage, current)) return false

  return input.others.every((user) => !older(current, user.needs))
}
