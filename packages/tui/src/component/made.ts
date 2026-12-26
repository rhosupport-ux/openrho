import type { SessionMessageInfo } from "@openrho/client"
import { openPath, openUrl } from "@openrho/util/open"
import { spawn } from "node:child_process"
import { existsSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { ourTool } from "../routes/session/step-mark"
import { executeCalls } from "../util/tool-display"

const KINDS = {
  "3D model": [".glb", ".gltf", ".stl", ".3mf", ".obj"],
  page: [".html", ".htm", ".svg", ".pdf"],
  picture: [".png", ".jpg", ".jpeg", ".webp", ".gif"],
  sound: [".mp3", ".wav", ".ogg", ".flac", ".m4a"],
  video: [".mp4", ".webm", ".mov"],
}

/** A thing a chat made that the person can look at: a file on this computer or a web address. */
export type Made = Readonly<{ kind: keyof typeof KINDS; name: string; target: string }>

const EXTENSIONS = Object.values(KINDS)
  .flat()
  .map((extension) => extension.slice(1))
  .join("|")
const NAMED = new RegExp(
  `https?://[^\\s<>()\\[\\]"'\`]+|(?:[A-Za-z]:(?=[\\\\/]))?[\\w.~/\\\\-]+\\.(?:${EXTENSIONS})(?![\\w/\\\\])`,
  "gi",
)

/** The tools whose result is a thing they made: ours that draw and model, not the ones that search. */
function makes(name: string) {
  if (name === "image_generate" || name === "video_generate") return true
  const ours = ourTool(name)
  return ours !== undefined && ["model", "picture"].includes(ours.mark) && !/search|find|list/.test(ours.tool)
}

/**
 * What these replies made: files the writing tools wrote, links to a model, picture, sound or video, and files they
 * name that were saved since these messages began (one made by a command). A file or page only read or cited does not
 * count.
 */
export function madeIn(
  messages: ReadonlyArray<SessionMessageInfo>,
  directory: string,
  isNew: (file: string) => boolean = savedSince(messages[0]?.time.created ?? 0),
): Made[] {
  const found = new Map<string, Made>()
  const add = (target: string, file = target) => {
    const extension = path.extname(file).toLowerCase()
    const kind = (Object.keys(KINDS) as (keyof typeof KINDS)[]).find((kind) => KINDS[kind].includes(extension))
    if (!kind) return
    // Made again is made newest.
    found.delete(target)
    found.set(target, { kind, target, name: path.basename(file) })
  }
  const read = (text: string) => {
    for (const [word] of text.matchAll(NAMED)) {
      const named = word.replace(/[.,;:!?]+$/, "")
      if (/^https?:/i.test(named)) {
        // A web page in an answer is one it cites: a page the chat made is a file it wrote.
        if (URL.canParse(named) && !KINDS.page.includes(path.extname(new URL(named).pathname).toLowerCase()))
          add(named, new URL(named).pathname)
        continue
      }
      // Never a file call on a network path: Windows signs in to the server it names, without anyone pressing.
      if (/^[\\/]{2}/.test(named)) continue
      const file = named.startsWith("~/") ? path.join(os.homedir(), named.slice(2)) : path.resolve(directory, named)
      if (isNew(file)) add(file)
    }
  }
  for (const message of messages) {
    if (message.type !== "assistant") continue
    for (const part of message.content) {
      if (part.type === "text") read(part.text)
      if (part.type !== "tool" || part.state.status !== "completed") continue
      if (part.name === "write" || part.name === "edit") {
        const file = part.state.input.path
        if (typeof file === "string") add(path.resolve(directory, file))
        continue
      }
      // A patch's result lists its files; a generator's names what it made, even when the reply does not.
      const calls = executeCalls(part.state.metadata?.toolCalls)
      if (part.name === "patch" || makes(part.name) || calls.some((call) => makes(call.tool)))
        for (const content of part.state.content) if (content.type === "text") read(content.text)
    }
  }
  return [...found.values()]
}

// A second of slack: some file systems keep coarse times.
function savedSince(time: number) {
  return (file: string) => {
    // The name came from a reply: a folder one may not enter, a path through a file or a name too long all throw,
    // and this runs while the screen is drawn.
    try {
      return (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? -Infinity) >= time - 1000
    } catch {
      return false
    }
  }
}

const system = {
  url: openUrl,
  file: openPath,
  start: (program: string, args: string[]) =>
    void spawn(program, args, { detached: true, stdio: "ignore" })
      .on("error", () => {})
      .unref(),
}

/** Where this computer keeps ShapeRho, when it has it. Its desktop takes a model's path as its last argument. */
function shapeRho(platform: NodeJS.Platform, env: NodeJS.ProcessEnv) {
  if (platform === "darwin") return existsSync("/Applications/ShapeRho.app") ? "/Applications/ShapeRho.app" : undefined
  if (platform !== "win32" || !env.LOCALAPPDATA) return
  const program = path.join(env.LOCALAPPDATA, "Programs", "rhobear-shaperho", "ShapeRho.exe")
  return existsSync(program) ? program : undefined
}

/** One press on a made thing. It answers with what to tell the person, and what to put on the clipboard. */
export async function openMade(
  thing: Made,
  here: { ssh: boolean; platform: NodeJS.Platform; env: NodeJS.ProcessEnv } = {
    ssh: Boolean(process.env.SSH_CONNECTION),
    platform: process.platform,
    env: process.env,
  },
  open: {
    url: (url: string) => unknown
    file: (target: string) => unknown
    start: (program: string, args: string[]) => unknown
  } = system,
): Promise<{ message: string; copy?: string }> {
  // Over ssh nothing opened here would be seen: the person gets the path or the link to take along.
  if (here.ssh) return { message: `Copied, to open on your computer: ${thing.target}`, copy: thing.target }
  if (/^https?:/i.test(thing.target)) {
    await open.url(thing.target)
    return { message: `Opening ${thing.name} in the browser` }
  }
  if (!existsSync(thing.target))
    return { message: `Not on this computer, path copied: ${thing.target}`, copy: thing.target }
  const shape = thing.kind === "3D model" ? shapeRho(here.platform, here.env) : undefined
  if (shape) {
    if (here.platform === "darwin") open.start("open", ["-a", shape, thing.target])
    else open.start(shape, [thing.target])
    // Released ShapeRho builds do not take a file from outside yet: the path goes along, so it can be opened there.
    return { message: `Opening ShapeRho. If ${thing.name} is not in it, its path is copied`, copy: thing.target }
  }
  await open.file(thing.target)
  if (thing.kind !== "3D model") return { message: `Opening ${thing.name}` }
  return { message: `Opening ${thing.name}. If nothing comes up, add this file at app.rhobear.ai: ${thing.target}` }
}
