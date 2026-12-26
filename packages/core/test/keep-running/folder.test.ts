import { afterEach, describe, expect, test } from "bun:test"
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
const read = (root: string, name: string) => fs.readFile(path.join(root, name), "utf8")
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

describe("a folder goes to the server", () => {
  test("whole, with its Git branch and what was not committed, and without its past", async () => {
    const home = await temp()
    git(home, "init", "-q", "-b", "work")
    await write(home, {
      "old.env.txt": "PAY_KEY=sk_live_deleted_long_ago_1234",
      "a.txt": "one\n",
      "run.sh": "#!/bin/sh\n",
    })
    await fs.chmod(path.join(home, "run.sh"), 0o755)
    git(home, "add", "-A")
    git(home, "commit", "-qm", "first, with a key")
    git(home, "rm", "-q", "old.env.txt")
    git(home, "commit", "-qm", "key taken out")
    git(home, "remote", "add", "origin", "https://ann:ghp_secrettokensecrettoken@example.com/a.git")
    await write(home, {
      "a.txt": "two, not committed\n",
      "new/ü b.txt": "new\n",
      ".gitignore": "node_modules\n",
      "node_modules/x.js": "x",
    })

    const server = path.join(await temp(), "work")
    const { parcel } = await send(home, server)

    expect(await read(server, "a.txt")).toBe("two, not committed\n")
    expect(await read(server, "new/ü b.txt")).toBe("new\n")
    expect(await gone(server, "node_modules")).toBe(true)
    if (process.platform !== "win32") expect((await fs.stat(path.join(server, "run.sh"))).mode & 0o111).not.toBe(0)
    expect(git(server, "branch", "--show-current")).toBe("work")
    expect(git(server, "show", "HEAD:a.txt")).toBe("one")
    expect(git(server, "rev-list", "--count", "HEAD")).toBe("1")
    expect(git(server, "remote")).toBe("")
    // Neither the deleted key nor the address with its token is anywhere in what travelled.
    const sent = await Promise.all(parcel.pieces.map((piece) => MoveFolder.piece(parcel, piece)))
    const objects = git(server, "cat-file", "--batch-all-objects", "--batch-check=%(objecttype) %(objectname)")
    const all = objects
      .split("\n")
      .map((line) => execFileSync("git", ["cat-file", ...line.split(" ")], { cwd: server }).toString())
    for (const text of [JSON.stringify(parcel), ...all, ...sent.map(String)]) {
      expect(text).not.toContain("sk_live_deleted")
      expect(text).not.toContain("ghp_secret")
    }
  })

  test("a folder without Git goes too", async () => {
    const home = await temp()
    await write(home, { "list.md": "milk\n", "node_modules/x.js": "x", "deep/er/file": "" })
    const server = path.join(await temp(), "list")
    const { looked } = await send(home, server)
    expect(await read(server, "list.md")).toBe("milk\n")
    expect(await read(server, "deep/er/file")).toBe("")
    expect(await gone(server, "node_modules")).toBe(true)
    expect(looked.left).toContainEqual({ path: "node_modules", why: "made-again" })
  })

  test("files with keys are named, and stay unless the person says so", async () => {
    const home = await temp()
    git(home, "init", "-q")
    await write(home, {
      ".gitignore": ".env\n",
      ".env": "PAY_KEY=sk_live_4242424242424242",
      "conf/id_rsa": "-----BEGIN OPENSSH PRIVATE KEY-----\n",
      "a.txt": "a",
    })
    const looked = await MoveFolder.look(home)
    expect(looked.keys.toSorted()).toEqual([".env", "conf/id_rsa"])
    const without = path.join(await temp(), "a")
    await send(home, without)
    expect(await gone(without, ".env")).toBe(true)
    expect(await gone(without, "conf/id_rsa")).toBe(true)
    const withKey = path.join(await temp(), "b")
    await send(home, withKey, { keys: [".env"] })
    expect(await read(withKey, ".env")).toContain("sk_live")
    expect(await gone(withKey, "conf/id_rsa")).toBe(true)
  })

  test("a link that leaves the folder stays and is named", async () => {
    if (process.platform === "win32") return
    const home = await temp()
    await write(home, { "a.txt": "a" })
    await fs.symlink("a.txt", path.join(home, "in"))
    await fs.symlink("/etc/hostname", path.join(home, "out"))
    const server = path.join(await temp(), "a")
    const { looked } = await send(home, server)
    expect(await fs.readlink(path.join(server, "in"))).toBe("a.txt")
    expect(await gone(server, "out")).toBe(true)
    expect(looked.left).toContainEqual({ path: "out", why: "link-outside" })
  })

  test("a piece that changed on the way is refused, and one that came twice is one", async () => {
    const home = await temp()
    await write(home, { "a.txt": "a".repeat(100) })
    const parcel = await MoveFolder.pack(home, await MoveFolder.look(home), { move: "mov_1", store: await temp() })
    const store = await temp()
    const piece = parcel.pieces[0]!
    const bytes = await MoveFolder.piece(parcel, piece)
    await expect(MoveFolder.keep(store, piece, Buffer.from("x".repeat(piece.size)))).rejects.toThrow(
      "changed on the way",
    )
    await expect(MoveFolder.unpack({ ...parcel, store }, path.join(store, "to"))).rejects.toThrow("missing")
    expect(await gone(store, "to")).toBe(true)
    await MoveFolder.keep(store, piece, bytes)
    await MoveFolder.keep(store, piece, bytes)
    expect(await MoveFolder.missing(store, parcel)).toEqual([])
  })
})

describe("and comes back", () => {
  const start = async () => {
    const home = await temp()
    git(home, "init", "-q", "-b", "work")
    await write(home, { "a.txt": "one\n", "b.txt": "b\n", "c.txt": "c\n" })
    git(home, "add", "-A")
    git(home, "commit", "-qm", "first")
    await write(home, { "a.txt": "two\n" })
    git(home, "commit", "-qam", "second")
    const server = path.join(await temp(), "work")
    const { parcel } = await send(home, server)
    return { home, server, parcel }
  }

  test("its commits stand on the person's own history, with what was not committed", async () => {
    const { home, server, parcel } = await start()
    await write(server, { "a.txt": "three\n" })
    git(server, "commit", "-qam", "third, on the server")
    git(server, "rm", "-q", "c.txt")
    git(server, "commit", "-qm", "fourth")
    await write(server, { "night.md": "done\n" })

    const result = await back(server, home, parcel)

    expect(git(home, "log", "--format=%s")).toBe("fourth\nthird, on the server\nsecond\nfirst")
    expect(git(home, "log", "-1", "--format=%an")).toBe("Ann")
    expect(git(home, "status", "--porcelain")).toBe("?? night.md")
    expect(await read(home, "a.txt")).toBe("three\n")
    expect(await gone(home, "c.txt")).toBe(true)
    expect(result.beside).toEqual([])
    // What was replaced or taken away is still somewhere.
    expect(await read(result.kept, "c.txt")).toBe("c\n")
  })

  test("a file changed on both sides is kept twice, by name", async () => {
    const { home, server, parcel } = await start()
    await write(server, { "a.txt": "theirs\n", "b.txt": "theirs\n" })
    await write(home, { "a.txt": "mine\n" })
    await fs.rm(path.join(home, "c.txt"))
    const result = await back(server, home, parcel)
    expect(await read(home, "a.txt")).toBe("mine\n")
    expect(await read(home, "a (from my server).txt")).toBe("theirs\n")
    expect(await read(home, "b.txt")).toBe("theirs\n")
    expect(await gone(home, "c.txt")).toBe(true)
    expect(result.beside).toEqual([{ path: "a.txt", as: "a (from my server).txt" }])
  })

  test("commits made at home meanwhile stay where they are; the server's get a branch of their own", async () => {
    const { home, server, parcel } = await start()
    await write(server, { "b.txt": "theirs\n" })
    git(server, "commit", "-qam", "on the server")
    await write(home, { "a.txt": "mine\n" })
    git(home, "commit", "-qam", "at home")
    const result = await back(server, home, parcel)
    expect(git(home, "log", "--format=%s", "work")).toBe("at home\nsecond\nfirst")
    expect(git(home, "log", "--format=%s", result.branch!)).toBe("on the server\nsecond\nfirst")
    expect(result.branch).toBe("work-from-server")
    expect(await read(home, "b.txt")).toBe("b\n")
  })

  test("nothing it brings can start by itself or reach outside the folder", async () => {
    if (process.platform === "win32") return
    const { home, server, parcel } = await start()
    const outside = await temp()
    await write(server, { ".git/hooks/post-checkout": "#!/bin/sh\ntouch /tmp/owned\n", "sub/ok.txt": "ok" })
    git(server, "config", "core.fsmonitor", "touch /tmp/owned")
    await fs.symlink(outside, path.join(server, "door"))
    const before = await read(home, ".git/config")
    const answer = await MoveFolder.packBack(server, parcel, { store: await temp() })
    await bring(answer, home, parcel)
    expect(await read(home, ".git/config")).toBe(before)
    expect(await gone(home, ".git/hooks/post-checkout")).toBe(true)
    expect(await gone(home, "door")).toBe(true)
    expect(await read(home, "sub/ok.txt")).toBe("ok")

    // A server that was taken over does not use our program: it writes the list by hand.
    const file = answer.files.find((item) => item.path === "sub/ok.txt")!
    await fs.symlink(outside, path.join(home, "mine"))
    for (const name of [
      "../x",
      "/tmp/x",
      "a/../../x",
      ".git/hooks/pre-commit",
      ".GIT/config",
      "sub/.git/config",
      "mine/x",
      "a\0b",
      "",
      "./x",
      "git~1/config",
      ".git /x",
    ]) {
      const evil = { ...answer, files: [{ ...file, path: name }], gone: [] }
      const result = await bring(evil, home, parcel)
      expect(result.refused).toEqual([name])
    }
    const link = {
      ...answer,
      files: [{ path: "l", link: "../../etc/passwd", size: 0, sha256: "", offset: 0 }],
      gone: [],
    }
    expect((await bring(link, home, parcel)).refused).toEqual(["l"])
    expect(
      (await bring({ ...answer, files: [], gone: ["../" + path.basename(outside), "mine/x"] }, home, parcel)).refused
        .length,
    ).toBe(2)
    expect(await fs.readdir(outside)).toEqual([])
  })

  test("a cut on the way back loses nothing: the second time ends what the first began, and a third does nothing", async () => {
    const { home, server, parcel } = await start()
    await write(server, { "a.txt": "three\n", "z.txt": "z\n" })
    git(server, "add", "-A")
    git(server, "commit", "-qm", "on the server")
    await fs.rm(path.join(server, "c.txt"))
    const answer = await MoveFolder.packBack(server, parcel, { store: await temp() })
    // The line is cut after the first file: the last one cannot be read.
    const torn = await temp()
    for (const name of await fs.readdir(answer.store)) await fs.cp(path.join(answer.store, name), path.join(torn, name))
    const broken = {
      ...answer,
      store: torn,
      files: answer.files.map((file) => (file.path === "z.txt" ? { ...file, sha256: "0".repeat(64) } : file)),
    }
    await expect(bring(broken, home, parcel)).rejects.toThrow("changed on the way")
    expect(git(home, "log", "-1", "--format=%s")).toBe("second")
    expect((await fs.readdir(home)).filter((name) => name.includes(".part"))).toEqual([])

    for (let time = 0; time < 2; time++) {
      const result = await bring(answer, home, parcel)
      expect(result).toMatchObject({ beside: [], refused: [], unfit: [], branch: "work", branches: [], stayed: [] })
      expect(git(home, "log", "--format=%s")).toBe("on the server\nsecond\nfirst")
      expect(git(home, "status", "--porcelain")).toBe("D c.txt")
      expect(git(home, "branch", "--format=%(refname:short)")).toBe("work")
    }
  })

  test("a commit made to break in is refused before anything here changes", async () => {
    const { home, server, parcel } = await start()
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: server,
      input: "[core]\n\tfsmonitor = touch /tmp/owned\n",
    })
    // Written by hand: Git itself would not make a tree that holds .git.
    const entry = Buffer.concat([Buffer.from("100644 config\0"), Buffer.from(blob.toString().trim(), "hex")])
    const tree = (data: Buffer) =>
      execFileSync("git", ["hash-object", "-t", "tree", "-w", "--stdin", "--literally"], { cwd: server, input: data })
        .toString()
        .trim()
    const evil = tree(Buffer.concat([Buffer.from("40000 .GIT\0"), Buffer.from(tree(entry), "hex")]))
    git(server, "reset", "-q", "--soft", git(server, "commit-tree", evil, "-p", "HEAD", "-m", "look, a present"))
    await write(server, { "a.txt": "theirs\n" })
    const answer = await MoveFolder.packBack(server, parcel, { store: await temp() })
    await expect(bring(answer, home, parcel)).rejects.toThrow("git index-pack")
    expect(await read(home, "a.txt")).toBe("two\n")
    expect(git(home, "status", "--porcelain")).toBe("")
  })

  test("names one Windows computer cannot tell apart, or cannot have, are put aside and named", () => {
    expect(MoveFolder.unfit(["A.txt", "a.txt", "b.txt", "aux.c", "x.", "y ", "q?.txt", "dir/NUL"], "win32")).toEqual([
      "a.txt",
      "aux.c",
      "x.",
      "y ",
      "q?.txt",
      "dir/NUL",
    ])
    expect(MoveFolder.unfit(["A.txt", "a.txt", "aux.c"], "linux")).toEqual([])
  })
})

const bring = async (answer: MoveFolder.Parcel, home: string, parcel: MoveFolder.Parcel) =>
  MoveFolder.bringBack(answer, home, parcel, { kept: await temp(), from: "my server" })

const start = async (more: Record<string, string> = {}) => {
  const home = await temp()
  git(home, "init", "-q", "-b", "work")
  await write(home, { "a.txt": "one\n", "b.txt": "b\n", ...more })
  git(home, "add", "-A", "-f")
  git(home, "commit", "-qm", "first")
  await write(home, { "a.txt": "two\n" })
  git(home, "commit", "-qam", "second")
  return home
}
const go = async (home: string, options = {}) => {
  const server = path.join(await temp(), "work")
  const { parcel } = await send(home, server, options)
  return { server, parcel }
}
test("a key file in the person's own commits is still in them afterwards", async () => {
  const home = await start({ ".env": "A=1\n", "test/id_rsa": "made up\n" })
  const { server, parcel } = await go(home)
  await write(server, { "a.txt": "three\n" })
  git(server, "commit", "-qam", "on the server")
  await back(server, home, parcel)
  expect(git(home, "ls-tree", "-r", "--name-only", "HEAD").split("\n")).toContain(".env")
})
test("amending the last commit there does not lose the person's history", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  await write(server, { "a.txt": "three\n" })
  git(server, "commit", "-qa", "--amend", "-m", "second, better")
  await back(server, home, parcel)
  expect(git(home, "log", "--format=%s", "work")).toContain("first")
})
test("a chain of links does not lead out", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  await write(server, { "top/x": "x", "d1/d2/y": "y" })
  await fs.symlink("../../top", path.join(server, "d1/d2/l1"))
  await fs.symlink("d1/d2/l1/../../secret", path.join(server, "l2"))
  await back(server, home, parcel)
  await fs.writeFile(path.join(path.dirname(home), "secret"), "outside").catch(() => undefined)
  const read1 = await read(home, "l2").catch((e) => String(e.code))
  await fs.rm(path.join(path.dirname(home), "secret"), { force: true })
  expect(read1).not.toBe("outside")
})
test("a link that stayed at home is not deleted by a commit -a there", async () => {
  const home = await start()
  await fs.symlink("/etc/hostname", path.join(home, "out"))
  git(home, "add", "-A")
  git(home, "commit", "-qm", "third")
  const { server, parcel } = await go(home)
  await write(server, { "a.txt": "four\n" })
  git(server, "commit", "-qam", "on the server")
  await back(server, home, parcel)
  expect(git(home, "ls-tree", "-r", "--name-only", "HEAD").split("\n")).toContain("out")
})
test("what the person had staged is still staged", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  await write(home, { "b.txt": "staged\n" })
  git(home, "add", "b.txt")
  await write(server, { "a.txt": "three\n" })
  git(server, "commit", "-qam", "on the server")
  await back(server, home, parcel)
  expect(git(home, "diff", "--cached", "--name-only")).toBe("b.txt")
})
test("a move name from the server does not steer a path here", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  await write(server, { "n.txt": "new\n" })
  const answer = await MoveFolder.packBack(server, parcel, { store: await temp() })
  const outside = await temp()
  await fs.writeFile(path.join(outside, "keep.part"), "mine")
  await fs.mkdir(path.join(home, "n.txt."), { recursive: true })
  const move = "/" + path.relative(path.join(home, "n.txt."), path.join(outside, "keep"))
  await MoveFolder.bringBack({ ...answer, move }, home, parcel, { kept: await temp(), from: "s" }).catch(
    () => undefined,
  )
  expect(await read(outside, "keep.part").catch(() => "GONE")).toBe("mine")
})
test("reset to an older place there: what comes back", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  git(server, "checkout", "-q", "--orphan", "fresh")
  git(server, "commit", "-qm", "a new beginning")
  git(server, "branch", "-M", "work")
  await back(server, home, parcel)
  expect(git(home, "log", "--format=%s", "work")).toContain("first")
})
test("another repository inside is not deleted by a commit -a there", async () => {
  const inner = await start()
  const home = await start()
  git(home, "-c", "protocol.file.allow=always", "submodule", "add", "-q", inner, "part")
  git(home, "commit", "-qm", "third")
  const { server, parcel } = await go(home)
  expect(git(server, "status", "--porcelain")).toBe("")
  await write(server, { "a.txt": "four\n" })
  git(server, "commit", "-qam", "on the server")
  await back(server, home, parcel)
  expect(git(home, "ls-tree", "HEAD", "part")).toContain("commit")
  expect(git(home, "status", "--porcelain")).toBe("")
})
test("the commits come home after a clean-up of the repository at home", async () => {
  const home = await start()
  const { server, parcel } = await go(home)
  git(home, "gc", "-q", "--prune=now")
  await write(server, { "a.txt": "three\n" })
  git(server, "commit", "-qam", "on the server")
  await back(server, home, parcel)
  expect(git(home, "log", "--format=%s")).toBe("on the server\nsecond\nfirst")
  await MoveFolder.forget(home, parcel.move)
  expect(git(home, "for-each-ref", "refs/openrho")).toBe("")
})
