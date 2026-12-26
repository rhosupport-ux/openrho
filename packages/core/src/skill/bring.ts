export * as SkillBring from "./bring.js"

/**
 * Skills from a folder or a repo: first only looked at, then copied into the person's own skills folder. What is copied
 * is text and the files beside it; nothing of it is run here.
 */
import type { Skill } from "@openrho/schema/skill"
import { isRecord } from "@openrho/util/record"
import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { ConfigMarkdown } from "../config/markdown.js"
import { GitHubAccount } from "../rho/github.js"
import { which } from "../util/which.js"
import { SkillCheck } from "./check.js"
import { SkillOwn } from "./own.js"

/** In the header of a skill that was brought in: the address it came from. */
export const FROM = "openrho/from"

const WAIT_MS = 90_000
const CHECK_MS = 20_000
const KEEP_MS = 10 * 60_000
const DEPTH = 6
const MOST = 500
const MOST_FILES = 400
const MOST_BYTES = 30 * 1024 * 1024
const SKIP = new Set([".git", "node_modules"])
const RUNS = /\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|php|ps1|bat|cmd|exe)$/i

/** Something the person can read and act on. */
export class BringError extends Error {}

interface Place {
  readonly repo?: string
  readonly branch?: string
  /** Inside the repo, or the folder itself. */
  readonly inside: string
}

export function parse(from: string, home: string): Place {
  const text = from.trim()
  const github =
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/\s?#]+)(?:\/([^\s?#]*))?)?\/?(?:[?#].*)?$/i.exec(
      text,
    )
  if (github) {
    const inside = decodeURIComponent(github[4] ?? "").replace(/(?:^|\/)SKILL\.md$/i, "")
    if (inside.split("/").includes("..")) throw new BringError("That address does not name a folder")
    return { repo: `https://github.com/${github[1]}/${github[2]}`, branch: github[3], inside }
  }
  if (/^https:\/\/[^\s]+$/i.test(text)) return { repo: text, inside: "" }
  if (/^[a-z][a-z+.-]+:\/\//i.test(text)) throw new BringError("Only a folder or an https address works here")
  const folder = path.resolve(
    home,
    text.replace(/^~(?=$|[\\/])/, () => home),
  )
  return { inside: /^SKILL\.md$/i.test(path.basename(folder)) ? path.dirname(folder) : folder }
}

const taken = new Map<string, { directory: string; at: number }>()

/** The newest state of the repo in a folder of its own, kept for the press on "Add" that follows the look. */
async function fetch(place: Place) {
  if (!place.repo) return { top: place.inside, root: place.inside }
  const key = createHash("sha256")
    .update(`${place.repo}#${place.branch ?? ""}`)
    .digest("hex")
    .slice(0, 24)
  const kept = taken.get(key)
  if (kept && Date.now() - kept.at < KEEP_MS)
    return { top: kept.directory, root: path.join(kept.directory, place.inside) }
  const git = which("git")
  if (!git) throw new BringError("Git is not on this computer")
  // Its own folder in tmp, never one inside a folder shared by name: that would belong to whoever made it first.
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), `openrho-skills-${key}-`))
  await new Promise<void>((resolve, reject) =>
    execFile(
      git,
      [
        ...GitHubAccount.gitKey(place.repo!),
        "-c",
        "core.symlinks=false",
        "clone",
        "--depth=1",
        "--single-branch",
        ...(place.branch ? [`--branch=${place.branch}`] : []),
        "--",
        place.repo!,
        directory,
      ],
      { env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" }, timeout: WAIT_MS, windowsHide: true },
      (error, _stdout, stderr) =>
        error
          ? reject(new BringError(error.killed ? "It took too long to fetch" : GitHubAccount.why(stderr)))
          : resolve(),
    ),
  ).catch(async (error) => {
    await fs.rm(directory, { recursive: true, force: true })
    throw error
  })
  if (kept) await fs.rm(kept.directory, { recursive: true, force: true })
  taken.set(key, { directory, at: Date.now() })
  return { top: directory, root: path.join(directory, place.inside) }
}

/** The files of one skill, links left out: one could point anywhere on this computer. */
async function files(directory: string) {
  const found: { file: string; size: number }[] = []
  const walk = async (inside: string) => {
    for (const entry of await fs.readdir(path.join(directory, inside), { withFileTypes: true })) {
      if (found.length >= MOST_FILES) return
      const file = path.join(inside, entry.name)
      if (entry.isDirectory() && !SKIP.has(entry.name)) await walk(file)
      if (entry.isFile()) found.push({ file, size: (await fs.stat(path.join(directory, file))).size })
    }
  }
  await walk("")
  return found
}

async function find(root: string) {
  const found: string[] = []
  const walk = async (directory: string, depth: number) => {
    if (found.length >= MOST) return
    const entries = await fs.readdir(directory, { withFileTypes: true })
    if (entries.some((entry) => entry.isFile() && entry.name === "SKILL.md")) {
      found.push(directory)
      return
    }
    if (depth === DEPTH) return
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP.has(entry.name)) await walk(path.join(directory, entry.name), depth + 1)
    }
  }
  await walk(root, 0).catch((error: NodeJS.ErrnoException) => {
    if (found.length) return
    throw new BringError(error.code === "ENOENT" ? "There is no such folder" : "That folder cannot be read")
  })
  return found
}

async function read(directory: string) {
  const markdown = ConfigMarkdown.parseOption(await fs.readFile(path.join(directory, "SKILL.md"), "utf8"))
  if (!markdown) return undefined
  const { name, description } = markdown.data
  return {
    data: markdown.data,
    text: markdown.content,
    name: typeof name === "string" && name.trim() ? name.trim() : path.basename(directory),
    description: typeof description === "string" ? description.trim() : undefined,
  }
}

/** The title a licence file opens with. A preamble below it may name other licences, so titles come first. */
const LICENSES: readonly (readonly [RegExp, string])[] = [
  [/Apache License,?\s+Version 2/i, "Apache 2.0"],
  [/GNU AFFERO GENERAL PUBLIC LICENSE/i, "AGPL"],
  [/GNU LESSER GENERAL PUBLIC LICENSE/i, "LGPL"],
  [/GNU LIBRARY GENERAL PUBLIC LICENSE/i, "LGPL"],
  [/GNU Free Documentation License/i, "GNU Free Documentation License"],
  [/GNU GENERAL PUBLIC LICENSE/i, "GPL"],
  [/\bMIT License\b/i, "MIT"],
  [/Mozilla Public License/i, "MPL"],
  [/Creative Commons[^\n]*|\bCC[ -]BY[\w. -]*/i, "Creative Commons"],
]

/** Phrases that name a licence whose file has no title. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  [/Permission is hereby granted, free of charge/i, "MIT"],
  [/Redistribution and use in source and binary forms/i, "BSD"],
  [/This is free and unencumbered software/i, "Unlicense"],
  [/Permission to use, copy, modify, and\/or distribute/i, "ISC"],
]

/** The earliest licence title in a text, so a mention in a preamble cannot take the place of the title above it. */
const titleIn = (text: string) =>
  LICENSES.map(([pattern, name]) => ({ name, at: text.search(pattern) }))
    .filter((row) => row.at >= 0)
    .sort((a, b) => a.at - b.at)[0]?.name

/** The licence a text names, or its first line when that line is a name and not a copyright notice. */
function licenseOf(text: string) {
  const known = titleIn(text.slice(0, 300)) ?? titleIn(text) ?? PHRASES.find(([pattern]) => pattern.test(text))?.[1]
  if (known) return known
  const line = text.match(/[^\s#=*-][^\n]*/)?.[0].trim()
  if (!line || /^(?:©|\(c\)|copyright\b)/i.test(line) || /\ball rights reserved\b/i.test(line)) return undefined
  return line.slice(0, 60)
}

/** A frontmatter value that names a licence file rather than a licence: "See LICENSE", "Complete terms in LICENSE.txt". */
async function pointsAtLicense(said: string, directory: string) {
  // A link names a licence by address: the file beside the skill does not stand in for it.
  if (/\b[a-z][a-z+.-]*:\/\//i.test(said)) return false
  if (/^(?:licen[cs]e|copying)(?:[-.][\w.-]+)?\.?$/i.test(said)) return true
  const named = said.match(/(?:^|[^\w/.-])((?:licen[cs]e|copying)[\w-]*(?:\.[\w-]+)*)/i)?.[1]
  if (!named || !/\b(?:see|read|terms|details|file)\b/i.test(said)) return false
  return fs.stat(path.join(directory, named)).then(
    () => true,
    () => false,
  )
}

const MOST_LICENSE_BYTES = 64 * 1024

/** A licence file's text, in the encoding its byte order mark names, cut to a bounded prefix. */
async function licenseText(file: string) {
  const handle = await fs.open(file, "r").catch(() => undefined)
  if (!handle) return undefined
  const read = await handle.read(new Uint8Array(MOST_LICENSE_BYTES), 0, MOST_LICENSE_BYTES, 0).catch(() => undefined)
  await handle.close().catch(() => undefined)
  if (!read) return undefined
  const bytes = read.buffer.subarray(0, read.bytesRead)
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe
  return new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(bytes)
}

/** A clone made with links off writes a link as the path it points at: that text names a file, not a licence. */
const linkOf = (text: string) => {
  const line = text.trim()
  if (!line || /\s/.test(line)) return undefined
  return line.includes("/") || /^(?:licen[cs]e|copying)[\w.-]*$/i.test(line) || /\.(?:txt|md|rst)$/i.test(line)
    ? line
    : undefined
}

/** The text of a licence file, following a link when the file is one and it stays inside `within`. */
async function licenseFile(file: string, within: string, depth = 0): Promise<string | undefined> {
  const text = await licenseText(file)
  if (text === undefined) return undefined
  const link = linkOf(text)
  if (!link) return text
  if (depth === 2) return undefined
  const target = path.resolve(path.dirname(file), link)
  if (target !== within && !target.startsWith(within + path.sep)) return undefined
  return licenseFile(target, within, depth + 1)
}

/** The licence file itself, in any of its forms. */
const PLAIN = /^(?:licen[cs]e|copying)(?:\.(?:md|txt|rst))?$/i

/**
 * A file named after a licence: LICENSE-MIT, COPYING.LESSER, LICENSE-APACHE-2.0.txt. Any other name after the usual
 * one (LICENSE-THIRD-PARTY, LICENSE-DOCS, a licence checker's settings) is about something else.
 */
const VARIANT =
  /^(?:licen[cs]e|copying)[-.](?:mit|apache|bsd|isc|mpl|gpl|lgpl|agpl|lesser|unlicense|zlib|cc0)(?:[-._]?(?:v?\d+(?:\.\d+)?|clause|only|or-later))*(?:\.(?:md|txt|rst))?$/i

/** Terms of its own, whatever they are called (LICENSE-COMMERCIAL): not one we can name, and not the repo's either. */
const OWN = /^(?:licen[cs]e|copying)[-_][^.]+(?:\.(?:md|txt|rst))?$/i
const ABOUT_ELSE = /third[-_ ]?part|notice|docs?|documentation|font|image|icon|asset|header|template|check|config/i

/**
 * The licences named in a folder's licence files, joined when several are. A file named after a licence says more
 * than the plain file beside it: COPYING.LESSER is the LGPL, COPYING the GPL. `null` means a licence file is there
 * but names none, so the repo's own licence must not stand in for it.
 */
async function licenseIn(directory: string, within = directory) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => [])
  const files = entries.filter((entry) => entry.isFile() && (PLAIN.test(entry.name) || VARIANT.test(entry.name)))
  if (!files.length)
    return entries.some((entry) => entry.isFile() && OWN.test(entry.name) && !ABOUT_ELSE.test(entry.name))
      ? null
      : undefined

  const named = async (chosen: typeof files) => {
    const names = await Promise.all(
      chosen
        .toSorted((a, b) => a.name.localeCompare(b.name))
        .map(async (entry) => {
          const text = await licenseFile(path.join(directory, entry.name), within)
          return text === undefined ? undefined : licenseOf(text)
        }),
    )
    return [...new Set(names.filter((name): name is string => !!name))]
  }

  const chosen = await named(files.filter((entry) => VARIANT.test(entry.name)))
  const names = chosen.length ? chosen : await named(files.filter((entry) => PLAIN.test(entry.name)))
  return names.join(", ") || null
}

/** Every file's name and content, so what is added later can be told apart from what was looked at. */
async function sum(directory: string, all: Awaited<ReturnType<typeof files>>) {
  const hash = createHash("sha256")
  for (const { file } of all.toSorted((a, b) => (a.file < b.file ? -1 : 1))) {
    const bytes = await fs.readFile(path.join(directory, file)).catch(() => undefined)
    hash.update(`${file}\0${bytes?.length ?? "unread"}\0`).update(bytes ?? "")
  }
  return hash.digest("hex")
}

const total = (all: Awaited<ReturnType<typeof files>>) => all.reduce((size, item) => size + item.size, 0)

async function start(file: string) {
  const handle = await fs.open(file, "r").catch(() => undefined)
  if (!handle) return undefined
  try {
    const { buffer, bytesRead } = await handle.read(
      new Uint8Array(SkillCheck.MOST_TEXT + 1),
      0,
      SkillCheck.MOST_TEXT + 1,
      0,
    )
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** What is there. Nothing is added yet. */
export async function look(from: string, home: string): Promise<Skill.Found> {
  const place = parse(from, home)
  const { top, root } = await fetch(place)
  const general = await licenseIn(top)
  const skills: Skill.Found["skills"][number][] = []
  const marks: string[] = []
  const until = performance.now() + CHECK_MS
  for (const directory of await find(root)) {
    const skill = await read(directory)
    if (!skill) continue
    const tools = skill.data["allowed-tools"]
    const said = skill.data.license
    // A value that names the file is a pointer: the file beside the skill names the licence.
    const named =
      typeof said === "string" && said.trim() && !(await pointsAtLicense(said.trim(), directory))
        ? said.trim()
        : undefined
    const local = named ? undefined : await licenseIn(directory, top)
    const license = named?.slice(0, 60) ?? (local === undefined ? general : local)
    const all = await files(directory)
    // One that is too big is refused on adding: its files are not all read here either.
    marks.push(total(all) > MOST_BYTES ? "too big" : await sum(directory, all))
    const texts: SkillCheck.File[] = []
    for (const { file } of all) texts.push({ file, bytes: await start(path.join(directory, file)) })
    const check = await SkillCheck.check(texts, home, until)
    skills.push({
      path: path.relative(root, directory).split(path.sep).join("/"),
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      ...(license ? { license } : {}),
      runs:
        /\bbash\b/i.test(JSON.stringify(tools ?? "")) ||
        check.programs.length > 0 ||
        all.some((item) => RUNS.test(item.file)),
      check,
    })
  }
  if (!skills.length) throw new BringError("There is no skill in it: a skill is a folder with a SKILL.md")
  const owner = place.repo && URL.canParse(place.repo) ? new URL(place.repo) : undefined
  return {
    from: from.trim(),
    ...(owner
      ? { owner: [owner.host, ...owner.pathname.split("/").filter(Boolean).slice(0, -1)].filter(Boolean).join("/") }
      : {}),
    skills,
    mark: markOf(marks),
  }
}

const markOf = (marks: readonly string[]) => createHash("sha256").update(marks.join("\n")).digest("hex")

/**
 * Copies what `look` found into `into`. A skill brought from the same place before is brought up to date. With the
 * `mark` of a look, only if the files are still the ones it read.
 */
export async function add(
  from: string,
  home: string,
  into: string,
  mark?: string,
): Promise<{ readonly ids: string[] }> {
  const { root } = await fetch(parse(from, home))
  const wanted: {
    directory: string
    skill: NonNullable<Awaited<ReturnType<typeof read>>>
    all: Awaited<ReturnType<typeof files>>
  }[] = []
  for (const directory of await find(root)) {
    const skill = await read(directory)
    if (!skill) continue
    const all = await files(directory)
    if (total(all) > MOST_BYTES) throw new BringError(`${skill.name} is too big`)
    wanted.push({ directory, skill, all })
  }
  if (mark !== undefined) {
    const marks: string[] = []
    for (const { directory, all } of wanted) marks.push(await sum(directory, all))
    if (markOf(marks) !== mark) throw new BringError("It has changed since it was read. Have it read again")
  }
  const address = from.trim()
  const ids: string[] = []
  await fs.mkdir(into, { recursive: true })
  const here = new Map<string, string>()
  const names = new Set(await fs.readdir(into))
  for (const id of names) {
    const skill = await read(path.join(into, id)).catch(() => undefined)
    if (skill && isRecord(skill.data.metadata) && skill.data.metadata[FROM] === address) here.set(skill.name, id)
  }
  for (const { directory, skill, all } of wanted) {
    const id = here.get(skill.name) ?? SkillOwn.free(SkillOwn.slug(skill.name), names)
    names.add(id)
    const target = path.join(into, id)
    await fs.rm(target, { recursive: true, force: true })
    for (const { file } of all) {
      if (file === "SKILL.md") continue
      await fs.mkdir(path.dirname(path.join(target, file)), { recursive: true })
      await fs.copyFile(path.join(directory, file), path.join(target, file))
    }
    await fs.mkdir(target, { recursive: true })
    // Last: the folder is watched, and a skill counts from the moment this file is there.
    await fs.writeFile(
      path.join(target, "SKILL.md"),
      SkillOwn.write(
        {
          ...skill.data,
          name: skill.name,
          metadata: {
            ...(isRecord(skill.data.metadata) ? skill.data.metadata : {}),
            [FROM]: address,
            [SkillOwn.OWN]: undefined,
          },
        },
        skill.text,
      ),
    )
    ids.push(id)
  }
  return { ids }
}
