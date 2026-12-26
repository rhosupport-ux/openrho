import { afterAll, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { SkillBring } from "@openrho/core/skill/bring"

const root = await fs.mkdtemp(path.join(os.tmpdir(), "skill-bring-"))
afterAll(() => fs.rm(root, { recursive: true, force: true }))

const put = async (file: string, text: string | Uint8Array) => {
  await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true })
  await fs.writeFile(path.join(root, file), text)
}

test("an address on GitHub names a repo, a branch and a folder", () => {
  expect(SkillBring.parse("https://github.com/obra/superpowers", root)).toEqual({
    repo: "https://github.com/obra/superpowers",
    branch: undefined,
    inside: "",
  })
  expect(SkillBring.parse("github.com/obra/superpowers/tree/main/skills/plan?x=1", root)).toEqual({
    repo: "https://github.com/obra/superpowers",
    branch: "main",
    inside: "skills/plan",
  })
  expect(SkillBring.parse("https://github.com/a/b.git", root).repo).toBe("https://github.com/a/b")
  expect(() => SkillBring.parse("https://github.com/a/b/tree/main/../../x", root)).toThrow()
  expect(() => SkillBring.parse("ext::sh -c id", root)).not.toThrow()
  expect(() => SkillBring.parse("file:///etc", root)).toThrow()
  expect(SkillBring.parse("~/mine/SKILL.md", root)).toEqual({ inside: path.join(root, "mine") })
})

test("skills are looked at, added, and brought up to date from the same place", async () => {
  await put("theirs/skills/plan/SKILL.md", "---\nname: Plan first\ndescription: Plans\nlicense: MIT\n---\n\nPlan.\n")
  await put("theirs/skills/check/SKILL.md", "---\nname: Check\n---\n\nCheck.\n")
  await put("theirs/skills/check/scripts/run.sh", "echo hi")
  await fs.symlink("/etc/hostname", path.join(root, "theirs/skills/check/outside"))
  const into = path.join(root, "mine")

  const found = await SkillBring.look("~/theirs", root)
  expect(
    found.skills.toSorted((a, b) => a.path.localeCompare(b.path)).map(({ check: _check, ...skill }) => skill),
  ).toEqual([
    { path: "skills/check", name: "Check", runs: true },
    { path: "skills/plan", name: "Plan first", description: "Plans", license: "MIT", runs: false },
  ])
  await expect(fs.readdir(into)).rejects.toThrow()

  const first = await SkillBring.add("~/theirs", root, into)
  expect(first.ids.toSorted()).toEqual(["check", "plan-first"])
  expect((await fs.readdir(path.join(into, "check"))).toSorted()).toEqual(["SKILL.md", "scripts"])
  const text = await fs.readFile(path.join(into, "plan-first/SKILL.md"), "utf8")
  expect(text).toContain('license: "MIT"')
  expect(text).toContain('"openrho/from":"~/theirs"')

  await put("theirs/skills/check/SKILL.md", "---\nname: Check\n---\n\nCheck twice.\n")
  expect((await SkillBring.add("~/theirs", root, into)).ids.toSorted()).toEqual(["check", "plan-first"])
  expect((await fs.readdir(into)).toSorted()).toEqual(["check", "plan-first"])
  expect(await fs.readFile(path.join(into, "check/SKILL.md"), "utf8")).toContain("Check twice.")
})

test("whose it is and what it allows are known before anything is added", async () => {
  await put("many/LICENSE", "\n  Apache License\n  Version 2.0, January 2004\n")
  await put("many/a/SKILL.md", "---\nname: A\n---\n\nA.\n")
  await put("many/b/SKILL.md", "---\nname: B\nlicense: Complete terms in LICENSE.txt\n---\n\nB.\n")
  await put("many/b/LICENSE.txt", "© 2026 Some Firm. All rights reserved.\n\nLICENSE: only with our service")
  await put("many/c/SKILL.md", "---\nname: C\nlicense: CC-BY-4.0\n---\n\nC.\n")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/many")).toEqual({
    A: "Apache 2.0",
    B: undefined,
    C: "CC-BY-4.0",
  })
  await put("bare/SKILL.md", "---\nname: Bare\n---\n\nX.\n")
  expect(await licenses("~/bare")).toEqual({ Bare: undefined })
})

test("a licence named in a suffixed file is read, and a pointer is followed", async () => {
  await put("dual/LICENSE-MIT", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("dual/LICENSE-APACHE", "Apache License\nVersion 2.0, January 2004")
  await put("dual/SKILL.md", "---\nname: Dual\n---\n\nDual.\n")
  await put("lgpl/COPYING", "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007")
  await put("lgpl/COPYING.LESSER", "GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007")
  await put("lgpl/SKILL.md", "---\nname: Lesser\n---\n\nLesser.\n")
  await put("pointer/SKILL.md", "---\nname: Pointer\nlicense: See LICENSE\n---\n\nPointer.\n")
  await put("pointer/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("pointed/SKILL.md", "---\nname: Pointed\nlicense: LICENSE\n---\n\nPointed.\n")
  await put("pointed/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("seeing/SKILL.md", "---\nname: Seeing\nlicense: See the LICENSE file\n---\n\nSeeing.\n")
  await put("seeing/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("terms/SKILL.md", "---\nname: Terms\nlicense: Complete terms in the LICENSE file\n---\n\nTerms.\n")
  await put("terms/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("dotted/SKILL.md", "---\nname: Dotted\nlicense: See LICENSE.\n---\n\nDotted.\n")
  await put("dotted/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("dotted-name/SKILL.md", "---\nname: DottedName\nlicense: LICENSE.\n---\n\nDottedName.\n")
  await put("dotted-name/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/dual")).toEqual({ Dual: "Apache 2.0, MIT" })
  expect(await licenses("~/lgpl")).toEqual({ Lesser: "LGPL" })
  expect(await licenses("~/pointer")).toEqual({ Pointer: "MIT" })
  expect(await licenses("~/pointed")).toEqual({ Pointed: "MIT" })
  expect(await licenses("~/seeing")).toEqual({ Seeing: "MIT" })
  expect(await licenses("~/terms")).toEqual({ Terms: "MIT" })
  expect(await licenses("~/dotted")).toEqual({ Dotted: "MIT" })
  expect(await licenses("~/dotted-name")).toEqual({ DottedName: "MIT" })
})

test("only a file named after a licence speaks beside the plain one", async () => {
  const firm = "Copyright 2026 Some Firm. All rights reserved."
  const mit = "MIT License\n\nPermission is hereby granted, free of charge"
  await put("third/LICENSE", firm)
  await put("third/LICENSE-THIRD-PARTY", mit)
  await put("third/license-checker.config.js", "module.exports = {}")
  await put("third/SKILL.md", "---\nname: Third\n---\n\nThird.\n")
  await put("docs/LICENSE", "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007")
  await put("docs/LICENSE-DOCS", "Creative Commons Attribution 4.0 International")
  await put("docs/LICENSE-3rdparty.csv", "Component,Origin,License,Copyright")
  await put("docs/SKILL.md", "---\nname: Docs\n---\n\nDocs.\n")
  await put("versioned/LICENSE-APACHE-2.0.txt", "Apache License\nVersion 2.0, January 2004")
  await put("versioned/LICENSE-BSD-3-Clause", "Redistribution and use in source and binary forms")
  await put("versioned/SKILL.md", "---\nname: Versioned\n---\n\nVersioned.\n")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/third")).toEqual({ Third: undefined })
  expect(await licenses("~/docs")).toEqual({ Docs: "GPL" })
  expect(await licenses("~/versioned")).toEqual({ Versioned: "Apache 2.0, BSD" })
})

test("a folder with only terms of its own never shows the repo's licence", async () => {
  await put("shop/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("shop/paid/LICENSE-COMMERCIAL", "Copyright 2026 Some Firm. You may use this after you buy it.")
  await put("shop/paid/SKILL.md", "---\nname: Paid\n---\n\nPaid.\n")
  await put("shop/noted/LICENSE-THIRD-PARTY", "Notices of the parts this uses")
  await put("shop/noted/SKILL.md", "---\nname: Noted\n---\n\nNoted.\n")
  const found = await SkillBring.look("~/shop", root)

  expect(Object.fromEntries(found.skills.map((skill) => [skill.name, skill.license]))).toEqual({
    Paid: undefined,
    Noted: "MIT",
  })
})

test("a licence file is named by its title, not by another licence its preamble mentions", async () => {
  await put(
    "gpl2/LICENSE",
    "GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991\n\nSome software is covered by the GNU Lesser General Public License instead.\n",
  )
  await put("gpl2/SKILL.md", "---\nname: Gpl2\n---\n\nGpl2.\n")
  await put(
    "gfdl/LICENSE",
    "GNU Free Documentation License\nVersion 1.3, 3 November 2008\n\nIt complements the GNU General Public License.\n",
  )
  await put("gfdl/SKILL.md", "---\nname: Gfdl\n---\n\nGfdl.\n")
  await put(
    "lgpl3/COPYING",
    "GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n\nIt incorporates the GNU General Public License.\n",
  )
  await put("lgpl3/SKILL.md", "---\nname: Lgpl3\n---\n\nLgpl3.\n")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/gpl2")).toEqual({ Gpl2: "GPL" })
  expect(await licenses("~/gfdl")).toEqual({ Gfdl: "GNU Free Documentation License" })
  expect(await licenses("~/lgpl3")).toEqual({ Lgpl3: "LGPL" })
})

test("a licence named by address stays the name, and a file beside it does not stand in", async () => {
  await put("url/SKILL.md", "---\nname: Url\nlicense: See https://opensource.org/license/mit/\n---\n\nUrl.\n")
  await put("url/LICENSE", "Apache License\nVersion 2.0, January 2004")
  await put("spdx/SKILL.md", "---\nname: Spdx\nlicense: Apache License 2.0\n---\n\nSpdx.\n")
  await put("spdx/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/url")).toEqual({ Url: "See https://opensource.org/license/mit/" })
  expect(await licenses("~/spdx")).toEqual({ Spdx: "Apache License 2.0" })
})

test("a licence written as a link names the licence it points at, and one pointing out names none", async () => {
  await put("linked/LICENSE", "LICENSE.txt")
  await put("linked/LICENSE.txt", "MIT License\n\nPermission is hereby granted, free of charge")
  await put("linked/SKILL.md", "---\nname: Linked\n---\n\nLinked.\n")
  await put("outside/LICENSE", "../secret.txt")
  await put("outside/SKILL.md", "---\nname: Outside\n---\n\nOutside.\n")
  await put("secret.txt", "Apache License\nVersion 2.0, January 2004")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/linked")).toEqual({ Linked: "MIT" })
  expect(await licenses("~/outside")).toEqual({ Outside: undefined })
})

// The administrator can read everything.
test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a licence that cannot be read names none, and the look still answers",
  async () => {
    await put("locked/SKILL.md", "---\nname: Locked\n---\n\nLocked.\n")
    await put("locked/LICENSE", "MIT License\n\nPermission is hereby granted, free of charge")
    await fs.chmod(path.join(root, "locked", "LICENSE"), 0o000)
    try {
      const found = await SkillBring.look("~/locked", root)
      expect(found).toMatchObject({ from: "~/locked", skills: [{ path: "", name: "Locked", runs: false }] })
      expect(found.skills[0].license).toBeUndefined()
      expect(found.skills[0].check?.unread).toEqual(["LICENSE"])
    } finally {
      await fs.chmod(path.join(root, "locked", "LICENSE"), 0o644)
    }
  },
)

test("a licence in UTF-16, or after a long notice, is still named", async () => {
  await put(
    "utf16/LICENSE",
    Buffer.from("\uFEFFMIT License\n\nPermission is hereby granted, free of charge", "utf16le"),
  )
  await put("utf16/SKILL.md", "---\nname: Utf16\n---\n\nUtf16.\n")
  await put("long/LICENSE", "Project notice\n" + "x".repeat(2000) + "\nMIT License\n")
  await put("long/SKILL.md", "---\nname: Long\n---\n\nLong.\n")
  const licenses = async (from: string) =>
    Object.fromEntries((await SkillBring.look(from, root)).skills.map((skill) => [skill.name, skill.license]))

  expect(await licenses("~/utf16")).toEqual({ Utf16: "MIT" })
  expect(await licenses("~/long")).toEqual({ Long: "MIT" })
})

test.skipIf(!Bun.which("git"))("a repo under a nested group says the whole owner", async () => {
  const home = path.join(root, "git")
  const serve = path.join(home, "serve")
  const repo = path.join(home, "repo")
  const config = path.join(home, "gitconfig")
  const git = async (cwd: string, ...args: string[]) => {
    const child = Bun.spawn(["git", ...args], {
      cwd,
      env: { ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" },
      stdout: "pipe",
      stderr: "pipe",
    })
    if ((await child.exited) !== 0) throw new Error(await new Response(child.stderr).text())
  }

  await fs.mkdir(path.join(repo, "skills", "plan"), { recursive: true })
  await fs.writeFile(path.join(repo, "LICENSE"), "MIT License\n\nPermission is hereby granted, free of charge")
  await fs.writeFile(path.join(repo, "skills", "plan", "SKILL.md"), "---\nname: Plan\n---\n\nPlan.\n")
  await fs.writeFile(config, `[url "${pathToFileURL(serve + path.sep).href}"]\n\tinsteadOf = https://gitlab.example/\n`)
  await git(repo, "init", "-q", "-b", "main")
  await git(repo, "add", ".")
  await git(repo, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "one")
  await fs.mkdir(path.join(serve, "group", "subgroup"), { recursive: true })
  await git(serve, "clone", "-q", "--bare", repo, "group/subgroup/repo.git")

  const previous = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM }
  process.env.GIT_CONFIG_GLOBAL = config
  process.env.GIT_CONFIG_NOSYSTEM = "1"
  try {
    const found = await SkillBring.look("https://gitlab.example/group/subgroup/repo", root)
    expect(found.owner).toBe("gitlab.example/group/subgroup")
    expect(found.skills.map((skill) => [skill.name, skill.license])).toEqual([["Plan", "MIT"]])
  } finally {
    if (previous.global === undefined) delete process.env.GIT_CONFIG_GLOBAL
    else process.env.GIT_CONFIG_GLOBAL = previous.global
    if (previous.system === undefined) delete process.env.GIT_CONFIG_NOSYSTEM
    else process.env.GIT_CONFIG_NOSYSTEM = previous.system
  }
})

test("a folder without a skill says so", async () => {
  await put("empty/readme.md", "x")
  await expect(SkillBring.look("~/empty", root)).rejects.toThrow("There is no skill in it")
  await expect(SkillBring.look("~/nowhere", root)).rejects.toThrow("There is no such folder")
})
