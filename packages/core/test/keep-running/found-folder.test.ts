import { afterEach, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { MoveFolder } from "@openrho/core/keep-running/folder"

const made: string[] = []
afterEach(async () => {
  for (const dir of made.splice(0)) await fs.rm(dir, { recursive: true, force: true })
})
const temp = async () => {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "keep-running-")))
  made.push(dir)
  return dir
}
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-c", "commit.gpgsign=false", ...args],
    {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim()
const write = async (root: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, name)), { recursive: true })
    await fs.writeFile(path.join(root, name), text)
  }
}
const gone = (root: string, name: string) =>
  fs.lstat(path.join(root, name)).then(
    () => false,
    () => true,
  )

/** One way: what `from` holds arrives in the empty folder `to`, through pieces as they travel. */
async function send(from: string, to: string, options: Partial<MoveFolder.Choice> = {}) {
  const looked = await MoveFolder.look(from)
  const parcel = await MoveFolder.pack(from, looked, { move: "mov_1", store: await temp(), ...options })
  const store = await temp()
  for (const piece of parcel.pieces) await MoveFolder.keep(store, piece, await MoveFolder.piece(parcel, piece))
  await MoveFolder.unpack({ ...parcel, store }, to)
  return { looked, parcel }
}
/** The way back, onto what the person's computer has now. */
async function back(from: string, home: string, parcel: MoveFolder.Parcel) {
  const answer = await MoveFolder.packBack(from, parcel, { store: await temp() })
  const kept = await temp()
  return { ...(await MoveFolder.bringBack(answer, home, parcel, { kept, from: "my server" })), kept }
}

/** Ann's repository with two commits, on the server as well. */
async function start(more: Record<string, string> = {}, prepare?: (home: string) => Promise<void>) {
  const home = await temp()
  git(home, "init", "-q", "-b", "main")
  await write(home, { "a.txt": "one\n", ...more })
  await prepare?.(home)
  git(home, "add", "-A")
  git(home, "commit", "-qm", "first")
  await write(home, { "b.txt": "b\n" })
  git(home, "add", "b.txt")
  git(home, "commit", "-qm", "second")
  const server = path.join(await temp(), "work")
  return { home, server }
}

test("amend: her branch keeps its past when the server amends the commit it got", async () => {
  const { home, server } = await start()
  const { parcel } = await send(home, server)
  await write(server, { "a.txt": "two\n" })
  git(server, "commit", "-qa", "--amend", "-m", "second, better")
  await back(server, home, parcel)
  expect(git(home, "log", "--format=%s", "main").split("\n")).toContain("first")
})

test("key file: a tracked key file that stayed is not deleted by the server's commits", async () => {
  const { home, server } = await start({ "conf/id_rsa": "-----BEGIN OPENSSH PRIVATE KEY-----\n" })
  const { parcel, looked } = await send(home, server)
  expect(looked.keys).toEqual(["conf/id_rsa"])
  await write(server, { "a.txt": "two\n" })
  git(server, "commit", "-qam", "work")
  await back(server, home, parcel)
  expect(git(home, "ls-tree", "-r", "--name-only", "HEAD").split("\n")).toContain("conf/id_rsa")
})

test("submodule: what cannot come along is not deleted by `git add -A` there", async () => {
  const inner = await temp()
  git(inner, "init", "-q")
  await write(inner, { x: "x" })
  git(inner, "add", "-A")
  git(inner, "commit", "-qm", "x")
  const { home, server } = await start({}, async (dir) => {
    git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", inner, "lib")
  })
  const { parcel } = await send(home, server)
  await write(server, { "a.txt": "two\n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "work")
  await back(server, home, parcel)
  expect(git(home, "ls-tree", "--name-only", "HEAD").split("\n")).toContain("lib")
})

test("ignored there: a file the server only began to ignore stays in her folder", async () => {
  const { home, server } = await start()
  await write(home, { "data.csv": "her numbers\n" })
  const { parcel } = await send(home, server)
  await write(server, { ".gitignore": "data.csv\n" })
  await back(server, home, parcel)
  expect(await gone(server, "data.csv")).toBe(false)
  expect(await gone(home, "data.csv")).toBe(false)
})

test("git init in a folder below: her files there stay", async () => {
  const home = await temp()
  await write(home, { "site/index.html": "hers\n" })
  const server = path.join(await temp(), "work")
  const { parcel } = await send(home, server)
  git(path.join(server, "site"), "init", "-q")
  await back(server, home, parcel)
  expect(await gone(home, "site/index.html")).toBe(false)
})

test("another branch: commits the server made on it come back, or are named", async () => {
  const { home, server } = await start()
  const { parcel } = await send(home, server)
  git(server, "checkout", "-qb", "feature")
  await write(server, { "f.txt": "a night's work\n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "feature")
  git(server, "checkout", "-q", "main")
  const result = await back(server, home, parcel)
  expect(git(home, "log", "--all", "--format=%s") + JSON.stringify({ ...result, kept: "" })).toContain("feature")
})

test("Windows line ends: nothing is changed there before anybody worked", async () => {
  const { home, server } = await start({}, async (dir) => {
    git(dir, "config", "core.autocrlf", "true")
    await write(dir, { "a.txt": "one\r\n", "w.txt": "x\r\ny\r\n" })
  })
  expect(git(home, "status", "--porcelain")).toBe("")
  await send(home, server)
  expect(git(server, "status", "--porcelain")).toBe("")
})

test("ignored result: what the server made in an ignored folder comes, or is named", async () => {
  const { home, server } = await start({ ".gitignore": "out/\n" })
  const { parcel } = await send(home, server)
  await write(server, { "out/report.pdf": "report" })
  const result = await back(server, home, parcel)
  expect((await gone(home, "out/report.pdf")) && !JSON.stringify({ ...result, kept: "" }).includes("out")).toBe(false)
})

test("a branch below the name of one at home does not close the way home", async () => {
  const { home, server } = await start({}, async () => {})
  git(home, "branch", "feature")
  const { parcel } = await send(home, server)
  git(server, "checkout", "-q", "-b", "feature/login")
  await write(server, { "login.txt": "x\n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "login")
  git(server, "checkout", "-q", "main")
  await write(server, { "a.txt": "two\n" })
  const brought = await back(server, home, parcel)
  expect(await fs.readFile(path.join(home, "a.txt"), "utf8")).toBe("two\n")
  expect(brought.branches.length).toBe(1)
})
test("a branch below one at home, when the chat stands on it", async () => {
  const { home, server } = await start({}, async () => {})
  git(home, "branch", "x")
  git(home, "branch", "feature-from-server")
  const { parcel } = await send(home, server)
  git(server, "checkout", "-q", "-b", "x/y")
  await write(server, { "login.txt": "x\n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "login")
  const brought = await back(server, home, parcel)
  expect(brought.branch).toBeDefined()
})
test("a branch started from nothing there holds no key file of home", async () => {
  const { home, server } = await start({ ".env": "KEY=made-up\n" })
  const { parcel } = await send(home, server)
  git(server, "checkout", "-q", "--orphan", "gh-pages")
  git(server, "rm", "-rfq", "--cached", ".")
  await write(server, { "index.html": "page\n" })
  git(server, "add", "index.html")
  git(server, "commit", "-qm", "site")
  git(server, "checkout", "-qf", "main")
  const brought = await back(server, home, parcel)
  expect(git(home, "ls-tree", "-r", "--name-only", brought.branches[0]!)).toBe("index.html")
})
test("files a sparse checkout hides are not staged as deleted afterwards", async () => {
  const { home, server } = await start({ "keep/a.txt": "a\n", "hidden/b.txt": "b\n" })
  git(home, "sparse-checkout", "set", "keep")
  const { parcel } = await send(home, server)
  await write(server, { "keep/a.txt": "new\n" })
  git(server, "add", "keep/a.txt")
  git(server, "commit", "-qm", "work")
  await back(server, home, parcel)
  expect(git(home, "status", "--porcelain")).toBe("")
  expect(git(home, "ls-tree", "-r", "--name-only", "HEAD")).toContain("hidden/b.txt")
})

test("an amended commit and the branch made from it keep the past, also when it is amended again", async () => {
  const { home, server } = await start({ ".env": "KEY=made-up\n" })
  const { parcel } = await send(home, server)
  git(server, "commit", "-q", "--amend", "-m", "once")
  git(server, "branch", "side")
  git(server, "commit", "-q", "--amend", "-m", "twice")
  await back(server, home, parcel)
  expect(git(home, "log", "--format=%s", "side").split("\n")).toEqual(["once", "first"])
  expect(git(home, "ls-tree", "-r", "--name-only", "side")).toContain(".env")
})

test("work the server commits in a sparse project deletes nothing it never saw", async () => {
  const { home, server } = await start({ "keep/a.txt": "a\n", "hidden/b.txt": "b\n" })
  git(home, "sparse-checkout", "set", "keep")
  const { parcel } = await send(home, server)
  await write(server, { "keep/a.txt": "new\n" })
  git(server, "commit", "-qam", "work")
  await back(server, home, parcel)
  expect(git(home, "status", "--porcelain")).toBe("")
  expect(git(home, "ls-tree", "-r", "--name-only", "HEAD")).toContain("hidden/b.txt")
})

test("a file became a folder there", async () => {
  const { home, server } = await start({ "util.py": "x = 1\n" })
  const { parcel } = await send(home, server)
  await fs.rm(path.join(server, "util.py"))
  await fs.rm(path.join(server, "b.txt"))
  await write(server, { "util.py/main.py": "x = 2\n", "b.txt/c": "c" })
  await back(server, home, parcel)
  expect(await fs.readFile(path.join(home, "util.py/main.py"), "utf8")).toBe("x = 2\n")
})

test("a folder became a file there", async () => {
  const { home, server } = await start({ "conf/a": "1", "conf/b": "2" })
  const { parcel } = await send(home, server)
  await fs.rm(path.join(server, "conf"), { recursive: true })
  await write(server, { conf: "one file now" })
  const brought = await back(server, home, parcel)
  expect(brought.removed.toSorted()).toEqual(["conf/a", "conf/b"])
})

test("a merge under way at home is not lost", async () => {
  const { home, server } = await start({ "m.txt": "base\n" })
  git(home, "switch", "-qc", "other")
  await write(home, { "m.txt": "other\n" })
  git(home, "commit", "-qam", "o")
  git(home, "switch", "-q", "main")
  await write(home, { "m.txt": "main\n" })
  git(home, "commit", "-qam", "m")
  const { parcel } = await send(home, server)
  expect(() => git(home, "merge", "other")).toThrow()
  await write(server, { "n.txt": "n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "n")
  await back(server, home, parcel)
  expect(git(home, "status", "--porcelain")).toContain("UU m.txt")
})

test("the repository was made anew there", async () => {
  const { home, server } = await start()
  const { parcel } = await send(home, server)
  await fs.rm(path.join(server, ".git"), { recursive: true })
  git(server, "init", "-q", "-b", "main")
  await write(server, { "x.txt": "x\n" })
  git(server, "add", "-A")
  git(server, "commit", "-qm", "anew")
  const brought = await back(server, home, parcel)
  expect(brought.stayed).toEqual([".git"])
  expect(await fs.readFile(path.join(home, "x.txt"), "utf8")).toBe("x\n")
  expect(git(home, "log", "--format=%s", "main").split("\n")).toContain("first")
})

test("a file of the person's own stands where a new folder would be: both are kept", async () => {
  const { home, server } = await start()
  const { parcel } = await send(home, server)
  await write(home, { notes: "mine" })
  await write(server, { "notes/today.md": "theirs" })
  const brought = await back(server, home, parcel)
  expect(await fs.readFile(path.join(home, "notes"), "utf8")).toBe("mine")
  expect(brought.unfit).toEqual(["notes/today.md"])
  const [aside] = (await fs.readdir(brought.kept!)).filter((name) => name.startsWith("unfit-"))
  expect(await fs.readFile(path.join(brought.kept!, aside!), "utf8")).toBe("theirs")
})
