/**
 * A chat's folder on its way to an always-on server and back. No archive: a list of files with a checksum each, their
 * bytes in pieces, and one Git commit without its past, so a key deleted long ago stays at home. What comes back is
 * treated as a stranger's: every name is checked here, nothing is written through a link, and Git takes objects only,
 * never hooks or settings.
 */
export * as MoveFolder from "./folder.js"

import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, existsSync } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout } from "node:timers/promises"
import { Schema } from "effect"
import { GuardPlace } from "../guard/place.js"
import { gitExecutable } from "../util/git-executable.js"

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

export const File = Schema.Struct({
  /** From the folder, with forward slashes. */
  path: Schema.String,
  size: Count,
  sha256: Schema.String,
  /** Where its bytes begin in the pieces put together. */
  offset: Count,
  executable: Schema.optional(Schema.Boolean),
  /** A link inside the folder: where it points, instead of bytes. */
  link: Schema.optional(Schema.String),
  /** Not in the last commit where it comes from. */
  open: Schema.optional(Schema.Boolean),
})
export type File = typeof File.Type

export const Piece = Schema.Struct({ sha256: Schema.String, size: Count, offset: Count })
export type Piece = typeof Piece.Type

/** How Git writes files at home. Without these every file of a Windows computer looks changed on a server. */
const Settings = Schema.Struct({
  autocrlf: Schema.optional(Schema.Literals(["true", "false", "input"])),
  eol: Schema.optional(Schema.Literals(["lf", "crlf"])),
  filemode: Schema.optional(Schema.Literals(["true", "false"])),
  symlinks: Schema.optional(Schema.Literals(["true", "false"])),
})

export const Parcel = Schema.Struct({
  move: Schema.String,
  files: Schema.Array(File),
  /** On the way back: what is no longer there. */
  gone: Schema.Array(Schema.String),
  /** On the way back: what stands there and does not come. */
  stays: Schema.optional(Schema.Array(Schema.String)),
  pieces: Schema.Array(Piece),
  git: Schema.optional(
    Schema.Struct({
      branch: Schema.String,
      /** The commit at home that `root` stands for. */
      base: Schema.String,
      /** The commit that travels first: the same files as `base`, without what was before it. */
      root: Schema.String,
      tip: Schema.String,
      /** On the way back: other branches with commits made there. */
      others: Schema.optional(Schema.Array(Schema.Struct({ branch: Schema.String, tip: Schema.String }))),
      settings: Schema.optional(Settings),
      /** Where the pack's bytes stand in the pieces. */
      size: Count,
      offset: Count,
      sha256: Schema.String,
    }),
  ),
})
/** `store` is where its pieces lie on this computer; it does not travel. */
export type Parcel = typeof Parcel.Type & { readonly store: string }

export type Left = {
  readonly path: string
  readonly why: "made-again" | "link-outside" | "inner-repository" | "special"
}
export type Look = {
  readonly files: readonly { readonly path: string; readonly size: number }[]
  readonly bytes: number
  /** Files that hold keys: they go only when the person names them. */
  readonly keys: readonly string[]
  readonly left: readonly Left[]
  /** Tracked files a sparse checkout does not put on the disk: they stay, like what cannot go. */
  readonly hidden: readonly string[]
  readonly git?: { readonly branch: string; readonly head: string }
}
export type Choice = {
  readonly move: string
  readonly store: string
  readonly keys?: readonly string[]
  /** The person chose something else: it stops at the next file. */
  readonly off?: AbortSignal
}

const PIECE = 8 * 1024 * 1024
/** Made again by the project's own tools, and often larger than the project. */
const MADE = new Set(["node_modules", ".venv", "venv", "__pycache__", ".turbo", ".next"])
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
// Below what is a file now there is nothing either.
const missingFile = (error: unknown) => ["ENOENT", "ENOTDIR"].includes((error as { code?: string }).code ?? "")
const stat = (file: string) => fs.lstat(file).catch((error) => (missingFile(error) ? undefined : Promise.reject(error)))

/** Git without anybody's hooks. */
function git(
  cwd: string,
  args: string[],
  options: { input?: string; file?: string; env?: Record<string, string> } = {},
) {
  return new Promise<Buffer>((resolve, reject) => {
    const child = execFile(
      gitExecutable(),
      ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", ...args],
      { cwd, encoding: "buffer", maxBuffer: 1024 * 1024 * 1024, env: { ...process.env, ...options.env } },
      (error, out, said) =>
        error ? reject(new Error(`git ${args[0]}: ${said.toString().trim() || error.message}`)) : resolve(out),
    )
    child.stdin?.on("error", () => undefined)
    if (options.file) createReadStream(options.file).on("error", reject).pipe(child.stdin!)
    else child.stdin?.end(options.input ?? "")
  })
}
/** The same, for more bytes than fit in memory. */
function gitInto(file: fs.FileHandle, cwd: string, args: string[], input: string) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(gitExecutable(), args, { cwd, stdio: ["pipe", file.fd, "pipe"] })
    const words: Buffer[] = []
    child.stderr!.on("data", (bytes: Buffer) => words.push(bytes))
    child.on("error", reject)
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`git ${args[0]}: ${Buffer.concat(words).toString().trim()}`)),
    )
    child.stdin!.on("error", () => undefined)
    child.stdin!.end(input)
  })
}
const line = async (cwd: string, args: string[], options?: Parameters<typeof git>[2]) =>
  (await git(cwd, args, options)).toString().trim()
const maybe = (cwd: string, args: string[]) => line(cwd, args).catch(() => undefined)
const nuls = (out: Buffer) => out.toString().split("\0").filter(Boolean)

/** The repository this folder is the root of, with a first commit; undefined for any other folder. */
async function repository(root: string) {
  if (!(await stat(path.join(root, ".git")))) return undefined
  const head = await maybe(root, ["rev-parse", "--verify", "HEAD^{commit}"])
  return { head, branch: (await maybe(root, ["symbolic-ref", "--short", "-q", "HEAD"])) || "openrho" }
}

/** What would go and what would not. Reads names and sizes only. */
export async function look(root: string): Promise<Look> {
  const repo = await repository(root)
  const names = repo
    ? nuls(await git(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"]))
    : await walk(root)
  // Git ignores most key files, and a person must still hear that they are there and stay.
  const ignored = repo
    ? nuls(await git(root, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"]))
    : []
  // In the commit and not on the disk, because the person looks at a part of the project only.
  const hidden = repo
    ? nuls(await git(root, ["ls-files", "-z", "-t", "--cached"])).flatMap((row) =>
        row.startsWith("S ") && !existsSync(path.join(root, row.slice(2))) ? [row.slice(2)] : [],
      )
    : []
  const left: Left[] = []
  const keys: string[] = []
  const files: { path: string; size: number }[] = []
  for (const name of [...new Set(names)].sort()) {
    const full = path.join(root, name)
    const info = await stat(full)
    if (!info) continue
    if (name.endsWith("/") || info.isDirectory()) {
      // A file in the last commit, and a folder now: what is in it is listed by itself.
      if (names.some((other) => other !== name && other.startsWith(name + "/"))) continue
      const made = MADE.has(path.basename(name))
      left.push({ path: name.replace(/\/$/, ""), why: made ? "made-again" : "inner-repository" })
      continue
    }
    if (info.isSymbolicLink()) {
      if (linkInside(name, await fs.readlink(full))) files.push({ path: name, size: 0 })
      else left.push({ path: name, why: "link-outside" })
      continue
    }
    if (!info.isFile()) {
      left.push({ path: name, why: "special" })
      continue
    }
    if (GuardPlace.secret("/" + name)) keys.push(name)
    files.push({ path: name, size: info.size })
  }
  for (const name of ignored) {
    if (name.endsWith("/")) left.push({ path: name.slice(0, -1), why: "made-again" })
    else if (GuardPlace.secret("/" + name)) {
      keys.push(name)
      files.push({ path: name, size: (await stat(path.join(root, name)))?.size ?? 0 })
    } else left.push({ path: name, why: "made-again" })
  }
  const goes = files.filter((file) => !keys.includes(file.path))
  return {
    files,
    bytes: goes.reduce((sum, file) => sum + file.size, 0),
    keys,
    left,
    hidden,
    ...(repo?.head && { git: { branch: repo.branch, head: repo.head } }),
  }
}

/** Every file below, and the folders that stay, each with a slash at its end. */
async function walk(root: string, below = ""): Promise<string[]> {
  const items = await fs.readdir(path.join(root, below), { withFileTypes: true })
  const names = await Promise.all(
    items.map(async (item) => {
      const name = below ? `${below}/${item.name}` : item.name
      if (!item.isDirectory()) return [name]
      if (MADE.has(item.name) || (await stat(path.join(root, name, ".git")))) return [name + "/"]
      return walk(root, name)
    }),
  )
  return names.flat()
}

/**
 * Whether a link at `name` stays in the folder, read without following anything. Up is only allowed at its start:
 * behind a name it would go up from wherever that name leads, and that may be another link.
 */
function linkInside(name: string, target: string) {
  if (!target || target.includes("\0") || path.posix.isAbsolute(target) || path.win32.isAbsolute(target)) return false
  const steps = target.replaceAll("\\", "/").split("/")
  const first = steps.findIndex((step) => step !== ".." && step !== "." && step !== "")
  if (first >= 0 && steps.slice(first).includes("..")) return false
  const end = path.posix.normalize(path.posix.join(path.posix.dirname(name), steps.join("/")))
  return end !== ".." && !end.startsWith("../") && !end.split("/").some(gitName)
}

/** `.git` under every name a file system may take for it. */
function gitName(segment: string) {
  const plain = segment
    .replace(/[\u200c-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/[. ]+$/, "")
    .toLowerCase()
  return plain === ".git" || /^git~\d+$/.test(plain) || plain.startsWith(".git:")
}

/** Text in pieces of its own, to travel beside a folder. */
export async function cut(store: string, text: string) {
  const out = writer(store)
  await out.add([Buffer.from(text)])
  await out.end()
  return out.pieces
}

/** Cuts bytes into pieces of one size, each named by its checksum. */
function writer(store: string) {
  const pieces: Piece[] = []
  let waiting: Buffer[] = []
  let held = 0
  let total = 0
  const flush = async (all: boolean) => {
    while (held >= PIECE || (all && held > 0)) {
      const joined = Buffer.concat(waiting)
      const bytes = joined.subarray(0, PIECE)
      waiting = joined.length > PIECE ? [joined.subarray(PIECE)] : []
      held = joined.length - bytes.length
      const piece = { sha256: sha(bytes), size: bytes.length, offset: total - held - bytes.length }
      await fs.writeFile(path.join(store, piece.sha256), bytes, { mode: 0o600 })
      pieces.push(piece)
    }
  }
  return {
    pieces,
    async add(source: AsyncIterable<Buffer> | Iterable<Buffer>) {
      const offset = total
      const hash = createHash("sha256")
      for await (const chunk of source) {
        hash.update(chunk)
        waiting.push(chunk)
        held += chunk.length
        total += chunk.length
        await flush(false)
      }
      return { offset, size: total - offset, sha256: hash.digest("hex") }
    },
    end: () => flush(true),
  }
}
type Writer = ReturnType<typeof writer>

async function entry(root: string, name: string, out: Writer): Promise<File> {
  const full = path.join(root, name)
  const info = await fs.lstat(full)
  if (info.isSymbolicLink()) return { path: name, link: await fs.readlink(full), size: 0, sha256: "", offset: 0 }
  const file = await fs.open(full, "r")
  try {
    const written = await out.add(file.createReadStream({ autoClose: false }) as AsyncIterable<Buffer>)
    return { path: name, ...written, ...((info.mode & 0o111) !== 0 && { executable: true }) }
  } finally {
    await file.close()
  }
}

/** Reads the folder into pieces, with its last commit alone when it has one. */
export async function pack(root: string, looked: Look, choice: Choice): Promise<Parcel> {
  const out = writer(choice.store)
  const wanted = looked.files.filter((file) => !looked.keys.includes(file.path) || choice.keys?.includes(file.path))
  const files: File[] = []
  for (const file of wanted) {
    choice.off?.throwIfAborted()
    files.push(await entry(root, file.path, out))
  }
  const sent = looked.git && (await rootless(root, looked, choice, out))
  await out.end()
  return { move: choice.move, store: choice.store, files, gone: [], pieces: out.pieces, ...(sent && { git: sent }) }
}

/** Where the commit that travelled first is kept at home, so that no clean-up takes it away while the chat is gone. */
const mark = (move: string) => `refs/openrho/${named(move)}`

/** The name of a move is made here. One that says anything else could lead a path or a ref somewhere. */
function named(move: string) {
  if (!/^mov_[0-9a-zA-Z]+$/.test(move)) throw new Error("This is no move")
  return move
}

/** The person's folder no longer needs to remember this move. */
export const forget = async (root: string, move: string) =>
  void ((await stat(path.join(root, ".git"))) && (await maybe(root, ["update-ref", "-d", mark(move)])))

/**
 * The last commit's files as a commit of its own. What stays at home is taken out of it as well: files with keys, and
 * what cannot travel, which would stand there as deleted and be committed as that.
 */
async function rootless(root: string, looked: Look, choice: Choice, out: Writer) {
  const { branch, head } = looked.git!
  const index = path.join(choice.store, "index")
  const env = { GIT_INDEX_FILE: index }
  await git(root, ["read-tree", head], { env })
  const cannot = new Set([...looked.left.map((item) => item.path), ...looked.hidden])
  const stay = nuls(await git(root, ["ls-files", "-z", "--cached"], { env })).filter(
    (name) => (GuardPlace.secret("/" + name) && !choice.keys?.includes(name)) || cannot.has(name),
  )
  if (stay.length > 0)
    await git(root, ["update-index", "-z", "--force-remove", "--stdin"], { env, input: stay.join("\0") + "\0" })
  const tree = await line(root, ["write-tree"], { env })
  const who = {
    GIT_AUTHOR_NAME: "OpenRho",
    GIT_AUTHOR_EMAIL: "openrho@localhost",
    GIT_COMMITTER_NAME: "OpenRho",
    GIT_COMMITTER_EMAIL: "openrho@localhost",
  }
  const start = await line(root, ["commit-tree", "--no-gpg-sign", tree], {
    env: who,
    input: "The work as it was when this chat moved here\n",
  })
  await git(root, ["update-ref", mark(choice.move), start])
  const written = await commits(root, choice, out, [start])
  return { branch, base: head, root: start, tip: start, settings: await settings(root), ...written }
}

async function settings(root: string): Promise<typeof Settings.Type> {
  const of = async <A extends string>(name: string, known: readonly A[]) => {
    const value = (await maybe(root, ["config", "--get", `core.${name}`]))?.toLowerCase()
    return known.find((item) => item === value)
  }
  const windows = process.platform === "win32"
  const said = {
    autocrlf: await of("autocrlf", ["true", "false", "input"]),
    eol: (await of("eol", ["lf", "crlf"])) ?? (windows ? "crlf" : undefined),
    filemode: (await of("filemode", ["true", "false"])) ?? (windows ? "false" : undefined),
    symlinks: await of("symlinks", ["true", "false"]),
  }
  return Object.fromEntries(Object.entries(said).filter(([, value]) => value !== undefined))
}

/** The objects of `tips` that are not in `without`, as one Git pack: no names, settings or hooks can be in it. */
async function commits(
  root: string,
  choice: { store: string },
  out: Writer,
  tips: readonly string[],
  without?: string,
) {
  const file = path.join(choice.store, "pack")
  const written = await fs.open(file, "w", 0o600)
  await gitInto(
    written,
    root,
    ["pack-objects", "--revs", "--stdout", "-q"],
    `${tips.join("\n")}\n${without ? `^${without}\n` : ""}`,
  ).finally(() => written.close())
  const handle = await fs.open(file, "r")
  try {
    return await out.add(handle.createReadStream({ autoClose: false }) as AsyncIterable<Buffer>)
  } finally {
    await handle.close()
    await fs.rm(file, { force: true })
  }
}

const HASH = /^[0-9a-f]{64}$/
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/

/** The bytes of one piece, as they travel. */
export const piece = (parcel: Pick<Parcel, "store">, want: Piece) => fs.readFile(pieceFile(parcel.store, want))

function pieceFile(store: string, want: Piece) {
  if (!HASH.test(want.sha256)) throw new Error("This piece has no checksum")
  return path.join(store, want.sha256)
}

/** Takes one piece in, only when it is what was announced. A second time changes nothing. */
export async function keep(store: string, want: Piece, bytes: Uint8Array) {
  const file = pieceFile(store, want)
  if (bytes.length !== want.size || sha(bytes) !== want.sha256) throw new Error("A piece changed on the way")
  await fs.writeFile(file + ".part", bytes, { mode: 0o600 })
  await fs.rename(file + ".part", file)
}

/** What has not arrived yet, so a move that was cut goes on where it was. */
export async function missing(store: string, parcel: Pick<Parcel, "pieces">) {
  const found = await Promise.all(parcel.pieces.map((item) => stat(pieceFile(store, item))))
  return parcel.pieces.filter((item, index) => found[index]?.size !== item.size)
}

/** The bytes between two places in the pieces put together, checked against their own checksum. */
async function* range(parcel: Parcel, at: { offset: number; size: number; sha256: string }) {
  const hash = createHash("sha256")
  const end = at.offset + at.size
  let seen = at.offset
  for (const item of parcel.pieces) {
    if (item.offset + item.size <= at.offset || item.offset >= end) continue
    if (item.offset > seen) break
    const bytes = await piece(parcel, item)
    const part = bytes.subarray(Math.max(0, at.offset - item.offset), Math.min(item.size, end - item.offset))
    hash.update(part)
    seen += part.length
    yield part
  }
  if (seen !== end || hash.digest("hex") !== at.sha256) throw new Error("A file changed on the way")
}

/** Writes one file beside its place and then puts it there, so a cut never leaves half a file. */
async function put(root: string, name: string, file: File, parcel: Parcel) {
  const full = path.join(root, name)
  await fs.mkdir(path.dirname(full), { recursive: true })
  const part = `${full}.${parcel.move}.part`
  await fs.rm(part, { force: true })
  if (file.link !== undefined) await fs.symlink(file.link, part)
  else {
    const handle = await fs.open(part, "wx", file.executable ? 0o755 : 0o644)
    try {
      for await (const bytes of range(parcel, file)) await handle.write(bytes)
    } catch (error) {
      await fs.rm(part, { force: true })
      throw error
    } finally {
      await handle.close()
    }
  }
  await fs.rename(part, full)
}

/** Takes the objects in. From a server they are checked whole: a tree that holds `.git` or leaves the folder is refused. */
async function takeCommits(root: string, parcel: Parcel, strict: boolean) {
  const sent = parcel.git!
  for (const id of [sent.base, sent.root, sent.tip, ...(sent.others ?? []).map((other) => other.tip)])
    if (!COMMIT.test(id)) throw new Error("This is no commit")
  const file = path.join(parcel.store, "pack")
  const handle = await fs.open(file, "w", 0o600)
  try {
    for await (const bytes of range(parcel, sent)) await handle.write(bytes)
  } finally {
    await handle.close()
  }
  try {
    await git(root, ["index-pack", ...(strict ? ["--strict"] : []), "--stdin"], { file })
  } finally {
    await fs.rm(file, { force: true })
  }
}

/** Puts the folder where nothing was. All of it stands beside its place first and is moved there at the end. */
export async function unpack(parcel: Parcel, to: string) {
  named(parcel.move)
  if ((await missing(parcel.store, parcel)).length > 0) throw new Error("Pieces are missing")
  if (await stat(to)) throw new Error("There is a folder with this name already")
  const beside = `${to}.${parcel.move}.part`
  await fs.rm(beside, { recursive: true, force: true })
  await fs.mkdir(beside, { recursive: true })
  try {
    if (parcel.git) {
      await git(beside, ["init", "-q"])
      for (const [name, value] of Object.entries(parcel.git.settings ?? {}))
        await git(beside, ["config", `core.${name}`, value])
      await takeCommits(beside, parcel, false)
      const ref = await branchRef(beside, parcel.git.branch)
      await git(beside, ["update-ref", ref, parcel.git.tip])
      await git(beside, ["symbolic-ref", "HEAD", ref])
      await git(beside, ["read-tree", "HEAD"])
      // Kept, so the way back knows where the person's own history ends.
      await git(beside, ["update-ref", mark(parcel.move), parcel.git.root])
    }
    for (const file of parcel.files) {
      if (await refusal(beside, file)) throw new Error(`This name cannot be here: ${file.path}`)
      await put(beside, file.path, file, parcel)
    }
    await fs.rename(beside, to)
  } catch (error) {
    await fs.rm(beside, { recursive: true, force: true })
    throw error
  }
}

async function branchRef(root: string, branch: string) {
  const ref = `refs/heads/${branch}`
  await git(root, ["check-ref-format", ref])
  return ref
}

/** The way back: only what is different from what went, with the commits made since. */
export async function packBack(root: string, went: Parcel, choice: { readonly store: string }): Promise<Parcel> {
  const looked = await look(root)
  const out = writer(choice.store)
  const before = new Map(went.files.map((file) => [file.path, file]))
  const committed = new Set(looked.git ? nuls(await git(root, ["ls-files", "-z", "--cached"])) : [])
  if (looked.git)
    for (const name of nuls(await git(root, ["diff", "--name-only", "-z", "--no-ext-diff", "--no-textconv", "HEAD"])))
      committed.delete(name)
  const listed = new Set(looked.files.map((file) => file.path))
  const stand: string[] = []
  const gone: string[] = []
  // Only what does not stand there any more is gone: Git may have been told there to look away from a file.
  for (const { path: name } of went.files.filter((file) => !listed.has(file.path))) {
    const info = await stat(path.join(root, name))
    const stands = info && !info.isDirectory() && !(await refusal(root, { path: name }))
    ;(stands ? stand : gone).push(name)
  }
  const files: File[] = []
  for (const name of [...listed, ...stand]) {
    const old = before.get(name)
    if (old && (await same(path.join(root, name), old))) continue
    files.push({ ...(await entry(root, name, out)), ...(!committed.has(name) && { open: true }) })
  }
  // Git may have been made anew there, with nothing of what travelled.
  const start =
    looked.git && went.git && (await maybe(root, ["cat-file", "-e", `${went.git.root}^{commit}`])) !== undefined
      ? went.git.root
      : undefined
  const repo = looked.git && start ? { ...looked.git, start, base: went.git!.base } : undefined
  const others = repo ? await branches(root, repo) : []
  const sent =
    repo && (repo.head !== start || others.length > 0)
      ? {
          branch: repo.branch,
          base: repo.base,
          root: repo.start,
          tip: repo.head,
          others,
          ...(await commits(root, choice, out, [repo.head, ...others.map((other) => other.tip)], repo.start)),
        }
      : undefined
  await out.end()
  const stays = [
    ...looked.left
      .map((item) => item.path)
      .filter((name) => !MADE.has(path.basename(name)) && !stand.some((file) => below(file, name))),
    // Commits in a folder that had no Git at home, or whose Git was made anew: its files come, their history does not.
    ...(looked.git && !start ? [".git"] : []),
  ]
  return { move: went.move, store: choice.store, files, gone, stays, pieces: out.pieces, ...(sent && { git: sent }) }
}

/** Both with `/` between their parts. */
export const below = (file: string, folder: string) => file === folder || file.startsWith(folder + "/")

/** The branches there with commits that did not come from home, but for the one in use. */
async function branches(root: string, now: { branch: string; start: string }) {
  const list = await line(root, ["for-each-ref", "--format=%(objectname) %(refname:lstrip=2)", "refs/heads"])
  return list
    .split("\n")
    .filter(Boolean)
    .map((row) => ({ tip: row.slice(0, row.indexOf(" ")), branch: row.slice(row.indexOf(" ") + 1) }))
    .filter((other) => other.branch !== now.branch && other.tip !== now.start)
}

/** What a folder looks like now: another answer when a file or a branch changed, without reading any file. */
export async function sign(root: string) {
  const looked = await look(root)
  const hash = createHash("sha256")
  for (const { path: name } of looked.files) {
    const info = await stat(path.join(root, name))
    hash.update(`${name}\0${info?.size} ${info?.mtimeMs}\0`)
  }
  if (looked.git) hash.update(await git(root, ["for-each-ref", "--format=%(objectname) %(refname)"]))
  return hash.digest("hex")
}

async function same(full: string, file: File) {
  const info = await stat(full)
  if (!info) return false
  if (file.link !== undefined) return info.isSymbolicLink() && (await fs.readlink(full)) === file.link
  if (!info.isFile() || info.size !== file.size) return false
  if (process.platform !== "win32" && ((info.mode & 0o111) !== 0) !== (file.executable ?? false)) return false
  const hash = createHash("sha256")
  const handle = await fs.open(full, "r")
  try {
    for await (const bytes of handle.createReadStream({ autoClose: false })) hash.update(bytes as Buffer)
  } finally {
    await handle.close()
  }
  return hash.digest("hex") === file.sha256
}

/** Why a name from elsewhere may not be written or taken away here; undefined when it may. */
async function refusal(root: string, file: Pick<File, "path" | "link">) {
  const parts = file.path.split("/")
  if (!file.path || /[\0\\]/.test(file.path) || path.win32.isAbsolute(file.path)) return "name"
  if (parts.some((part) => !part || part === "." || part === ".." || gitName(part))) return "name"
  if (file.link !== undefined && (process.platform === "win32" || !linkInside(file.path, file.link))) return "link"
  // Through no link on the way, whoever made it.
  for (let depth = 1; depth < parts.length; depth++) {
    const info = await stat(path.join(root, ...parts.slice(0, depth)))
    if (!info) break
    if (info.isSymbolicLink()) return "link"
    if (!info.isDirectory()) return "file"
  }
}

const RESERVED = /^(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³]|conin\$|conout\$)(?:\.|$)/i

/** Names this kind of computer cannot hold, or cannot tell from one before them. */
export function unfit(names: readonly string[], platform: NodeJS.Platform = process.platform) {
  if (platform !== "win32" && platform !== "darwin") return []
  const seen = new Set<string>()
  return names.filter((name) => {
    const folded = name.normalize("NFC").toLowerCase()
    const twice = seen.has(folded)
    seen.add(folded)
    if (twice || platform === "darwin") return twice
    return name.split("/").some((part) => RESERVED.test(part) || /[. ]$/.test(part) || /[<>:"|?*\x01-\x1f]/.test(part))
  })
}

export type Brought = {
  /** Changed on both sides: the person's own stayed, the other stands beside it under this name. */
  readonly beside: readonly { readonly path: string; readonly as: string }[]
  /** Not written, because a name or a link led somewhere it may not. */
  readonly refused: readonly string[]
  /** Names this computer cannot hold; their files lie with what was replaced. */
  readonly unfit: readonly string[]
  /** The branch the commits are on, when any came. */
  readonly branch?: string
  /** Other branches that came, under the names they have here. */
  readonly branches: readonly string[]
  /** Deleted there, so taken away here. */
  readonly removed: readonly string[]
  /** How many files here were replaced by a newer one from there. */
  readonly replaced: number
  /** Where what was replaced or taken away lies now, when anything was. */
  readonly kept?: string
  /** Made there and not brought along. */
  readonly stayed: readonly string[]
  /** Timers that are new or were changed there. They wait until the person looks at them. */
  readonly paused: readonly string[]
  /** Why the last copy could not be taken in; the chat went on as it had left. */
  readonly lost?: string
}

/** Whether this computer has Git at all. */
export const hasGit = async () => (await maybe(process.cwd(), ["--version"])) !== undefined

/**
 * Brings what changed on the server into the person's folder. A file they did not touch is replaced, and what it was
 * goes to `kept`; one they changed too stays theirs. Asked twice, the second time finds nothing left to do.
 */
export async function bringBack(
  answer: Parcel,
  root: string,
  went: Parcel,
  options: { readonly kept: string; readonly from: string },
): Promise<Brought> {
  if (named(answer.move) !== went.move) throw new Error("This is another move")
  if ((await missing(answer.store, answer)).length > 0) throw new Error("Pieces are missing")
  const before = new Map(went.files.map((file) => [file.path, file]))
  const commits = answer.git && went.git ? await adopt(root, answer, went.git) : undefined
  const refused: string[] = []
  const beside: { path: string; as: string }[] = []
  const odd = new Set(unfit(answer.files.map((file) => file.path)))
  const keepOld = async (name: string) => {
    const to = path.join(options.kept, name)
    await fs.mkdir(path.dirname(to), { recursive: true })
    await fs.cp(path.join(root, name), to, { verbatimSymlinks: true })
  }
  // What is gone goes first: a folder may stand now where a file was, or a file where a folder was.
  for (const name of answer.gone) {
    const old = before.get(name)
    const why = await refusal(root, { path: name })
    if (!old || (why && why !== "file")) {
      refused.push(name)
      continue
    }
    if (commits?.apart || !(await same(path.join(root, name), old))) continue
    await keepOld(name)
    await fs.rm(path.join(root, name))
  }
  for (const file of answer.files) {
    const why = await refusal(root, file)
    // A file of the person's own stands where its folder would be.
    if (why === "file") odd.add(file.path)
    else if (why) {
      refused.push(file.path)
      continue
    }
    // Its commit stands on a branch of its own: writing it here would mix it into what the person did since.
    if (commits?.apart && !file.open) continue
    if (odd.has(file.path)) {
      await put(options.kept, `unfit-${sha(Buffer.from(file.path)).slice(0, 12)}`, file, answer)
      continue
    }
    const full = path.join(root, file.path)
    const old = before.get(file.path)
    if (await same(full, file)) continue
    const found = await stat(full)
    const empty = found?.isDirectory() && (await everyFile(full)).length === 0
    if (empty) await fs.rm(full, { recursive: true })
    const here = empty ? undefined : found
    if (here && !(old && (await same(full, old)))) {
      const as = await free(root, file.path, options.from, file)
      if (as) {
        await put(root, as, file, answer)
        beside.push({ path: file.path, as })
      }
      continue
    }
    if (!here && old) {
      // Taken away at home and changed there: it comes back, since nobody saw the new one yet.
      await put(root, file.path, file, answer)
      continue
    }
    if (here) await keepOld(file.path)
    await put(root, file.path, file, answer)
  }
  await commits?.finish()
  // Read from what lies there, so a second time after a cut says the same.
  const kept = (await stat(options.kept))
    ? (await everyFile(options.kept)).filter((name) => !name.startsWith("unfit-"))
    : []
  const removed = answer.gone.filter((name) => kept.includes(name))
  const stayed: string[] = []
  for (const name of answer.stays ?? [])
    if (name === ".git" || (!(await refusal(root, { path: name })) && !(await stat(path.join(root, name)))))
      stayed.push(name)
  return {
    beside,
    refused,
    unfit: [...odd],
    ...(commits?.branch && { branch: commits.branch }),
    branches: commits?.others ?? [],
    removed,
    replaced: kept.length - removed.length,
    ...((kept.length > 0 || odd.size > 0) && { kept: options.kept }),
    stayed,
    paused: [],
  }
}

/** Every file in a folder of ours. */
async function everyFile(root: string, from = ""): Promise<string[]> {
  const items = await fs.readdir(path.join(root, from), { withFileTypes: true })
  const names = await Promise.all(
    items.map((item) => {
      const name = from ? `${from}/${item.name}` : item.name
      return item.isDirectory() ? everyFile(root, name) : [name]
    }),
  )
  return names.flat()
}

/** A name beside the person's own file that is not taken; undefined when this very file is there already. */
async function free(root: string, name: string, from: string, file: File) {
  const where = path.posix.parse(name)
  const label =
    from
      .replace(/[^\p{L}\p{N} _-]/gu, "")
      .trim()
      .slice(0, 40) || "server"
  for (let count = 1; ; count++) {
    const as = path.posix.join(where.dir, `${where.name} (from ${label}${count > 1 ? " " + count : ""})${where.ext}`)
    const full = path.join(root, as)
    if (!(await stat(full))) return as
    if (await same(full, file)) return undefined
  }
}

/** Puts the commits made on the server onto the commit they grew from here, under their own authors. */
async function adopt(root: string, answer: Parcel, went: NonNullable<Parcel["git"]>) {
  const sent = answer.git!
  await takeCommits(root, answer, true)
  const here = new Map([[went.root, went.base]])
  const stayed = await entriesOnlyIn(root, went.base, went.root)
  // A first commit made anew there stands for the one that travelled, so it goes on from what was before that one.
  const stamp = (id: string) => line(root, ["show", "-s", "--no-show-signature", "--format=%an <%ae> %aI", id])
  const travelled = await stamp(went.root)
  const past = (await line(root, ["show", "-s", "--no-show-signature", "--format=%P", went.base]))
    .split(" ")
    .filter(Boolean)
  const tips = (sent.others ?? []).map((other) => other.tip)
  const list = await line(root, [
    "rev-list",
    "--topo-order",
    "--reverse",
    "--parents",
    sent.tip,
    ...tips,
    "^" + went.root,
  ])
  // What goes on from what travelled, also where that commit was made anew. A branch started from nothing there, as one
  // for a website, is none of it: neither the person's past nor what stayed at home belongs in it.
  const main = sent.branch === went.branch ? sent.tip : sent.others?.find((other) => other.branch === went.branch)?.tip
  const ours = new Set([went.root])
  if (main)
    for (const id of (await line(root, ["rev-list", "--first-parent", main, "^" + went.root])).split("\n")) ours.add(id)
  for (const row of list.split("\n").filter(Boolean)) {
    const [id, ...parents] = row.split(" ")
    if (parents.some((parent) => ours.has(parent)) || (parents.length === 0 && (await stamp(id!)) === travelled))
      ours.add(id!)
    const goesOn = ours.has(id!)
    const said = (
      await git(root, [
        "show",
        "-s",
        "--no-show-signature",
        "--format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B",
        id!,
      ])
    )
      .toString()
      .split("\0")
    const made = await line(
      root,
      [
        "commit-tree",
        "--no-gpg-sign",
        await withStayed(root, answer.store, `${id}^{tree}`, goesOn ? stayed : ""),
        ...(parents.length > 0 ? parents.map((parent) => here.get(parent) ?? parent) : goesOn ? past : []).flatMap(
          (parent) => ["-p", parent],
        ),
      ],
      {
        input: said.slice(6).join("\0"),
        env: {
          GIT_AUTHOR_NAME: said[0] || "unknown",
          GIT_AUTHOR_EMAIL: said[1] || "unknown",
          GIT_AUTHOR_DATE: said[2]!,
          GIT_COMMITTER_NAME: said[3] || "unknown",
          GIT_COMMITTER_EMAIL: said[4] || "unknown",
          GIT_COMMITTER_DATE: said[5]!,
        },
      },
    )
    here.set(id!, made)
  }
  const tip = here.get(sent.tip)!
  const now = await repository(root)
  const own = await branchRef(root, went.branch)
  // Straight on only while nobody committed or changed branches here, and the server stayed on the same branch and
  // built on what it was given: otherwise the person's own last commit would no longer be in their branch.
  const straight =
    (await maybe(root, ["merge-base", "--is-ancestor", went.root, sent.tip])) !== undefined &&
    now?.head === went.base &&
    sent.branch === went.branch &&
    (await maybe(root, ["symbolic-ref", "-q", "HEAD"])) === own &&
    // Nor in the middle of a merge: what they are about to commit is not touched.
    !(await line(root, ["ls-files", "--unmerged"])) &&
    (await maybe(root, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])) === undefined
  // Under a name that is free here, or that stands for this very commit since a time before.
  const beside = async (branch: string, commit: string) => {
    const has = (name: string) => maybe(root, ["rev-parse", "--verify", "-q", `refs/heads/${name}`])
    // Git keeps no `feature/login` where a `feature` stands, and the other way round.
    const above = branch.split("/").map((_, index, all) => all.slice(0, index).join("/"))
    const blocked = (await Promise.all(above.filter(Boolean).map(has))).some(Boolean)
    const plain = (blocked ? branch.replaceAll("/", "-") : branch).replace(/-from-server$/, "")
    for (let count = blocked ? 2 : 1; ; count++) {
      const name = count === 1 ? branch : `${plain}-from-server${count > 2 ? "-" + (count - 1) : ""}`
      const ref = await branchRef(root, name)
      const taken = await has(name)
      if (taken === commit) return { name, ref }
      if (!taken && !(await line(root, ["for-each-ref", "--count=1", ref + "/"]))) return { name, ref }
    }
  }
  const others: string[] = []
  for (const other of sent.others ?? []) {
    const commit = here.get(other.tip) ?? other.tip
    const { name, ref } = await beside(other.branch, commit)
    await git(root, ["update-ref", ref, commit])
    others.push(name)
  }
  if (sent.tip === went.root) return { apart: false, others, finish: async () => undefined }
  // A second time after a cut: it was all done.
  if (now?.head === tip) return { apart: false, branch: now.branch, others, finish: async () => undefined }
  if (straight)
    return {
      apart: false,
      branch: went.branch,
      others,
      async finish() {
        // First what is staged, then the branch: cut in between, the next time does both again.
        await stageOver(root, went.base, tip)
        await git(root, ["update-ref", "-m", "openrho: back from the server", own, tip, went.base])
      },
    }
  const { name, ref } = await beside(`${sent.branch}-from-server`, tip)
  return { apart: true, branch: name, others, finish: async () => void (await git(root, ["update-ref", ref, tip])) }
}

/** `mode id 0 name` for each file of one commit that the other does not have, as `update-index` reads them. */
async function entriesOnlyIn(root: string, whole: string, part: string) {
  const list = async (commit: string) => nuls(await git(root, ["ls-tree", "-r", "-z", "--full-tree", commit]))
  const name = (entry: string) => entry.slice(entry.indexOf("\t") + 1)
  const there = new Set((await list(part)).map(name))
  return (await list(whole))
    .filter((entry) => !there.has(name(entry)))
    .map((entry) => {
      const [mode, , id] = entry.slice(0, entry.indexOf("\t")).split(" ")
      return `${mode} ${id} 0\t${name(entry)}\0`
    })
    .join("")
}

/** A tree from the server with what stayed at home back in its place: nobody there could know of it. */
async function withStayed(root: string, store: string, tree: string, stayed: string) {
  if (!stayed) return tree
  const env = { GIT_INDEX_FILE: path.join(store, "index") }
  await git(root, ["read-tree", tree], { env })
  await git(root, ["update-index", "--add", "--replace", "-z", "--index-info"], { env, input: stayed })
  return line(root, ["write-tree"], { env })
}

/**
 * Moves what Git has ready for the next commit from one commit to a later one, in a copy of the person's own index: what
 * they staged stays staged, and what a sparse checkout hides stays hidden. Git's own lock keeps other programs out.
 */
async function stageOver(root: string, from: string, to: string) {
  const index = path.resolve(root, await line(root, ["rev-parse", "--git-path", "index"]))
  const take = async (tries: number): Promise<fs.FileHandle> => {
    try {
      return await fs.open(`${index}.lock`, "wx")
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error
      if (tries === 0) throw new Error("Another program uses Git in this folder now")
      await setTimeout(250)
      return take(tries - 1)
    }
  }
  // An editor that looks at the folder holds it for a moment only.
  const lock = await take(20)
  const beside = `${index}.openrho`
  try {
    const env = { GIT_INDEX_FILE: beside }
    if (await stat(index)) await fs.copyFile(index, beside)
    else await git(root, ["read-tree", from], { env })
    const raw = nuls(await git(root, ["diff-tree", "-r", "-z", "--no-renames", from, to]))
    const changed: string[] = []
    for (let at = 0; at + 1 < raw.length; at += 2) {
      const [, mode, , id] = raw[at]!.split(" ")
      changed.push(`${mode} ${id} 0\t${raw[at + 1]}\0`)
    }
    if (changed.length > 0)
      await git(root, ["update-index", "--add", "--replace", "-z", "--index-info"], { env, input: changed.join("") })
    await fs.rename(beside, index)
  } finally {
    await lock.close()
    await fs.rm(`${index}.lock`, { force: true })
    await fs.rm(beside, { force: true })
  }
}
