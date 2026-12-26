import type { SessionMessageInfo } from "@openrho/client/promise"
import { collapseExecuteCalls } from "@openrho/session-ui/timeline/codemode"
import { toolName } from "@openrho/session-ui/timeline/facts"
import { noise } from "./made"

// What a person opens to look at. Code is in Review, with what changed in it.
const LOOKED_AT =
  "html?|pdf|docx?|xlsx?|pptx?|excalidraw|stl|3mf|glb|gltf|csv|tsv|odt|ods|odp|png|jpe?g|webp|gif|svg|mp4|webm|mp3|wav|md|txt"

// An .obj is a 3D model when the agent wrote it as text. One that a command left behind is more often a compiler's.
const SHOWN = new RegExp(`\\.(?:${LOOKED_AT}|obj)$`, "i")

// In quotes or backticks or a link a name may hold blanks, bare it may not.
const NAMED = new RegExp(
  `\\]\\(<?([^)>\\n]+?\\.(?:${LOOKED_AT}))>?\\)|[\`"“]([^\`"”\\n]+?\\.(?:${LOOKED_AT}))[\`"”]|((?:[A-Za-z]:|~)?[\\w./\\\\-]*[\\w-]\\.(?:${LOOKED_AT}))(?![\\w/\\\\])`,
  "gi",
)

const lastName = (path: string) => path.split(/[\\/]/).at(-1) ?? path

/**
 * The documents and pictures of the last answer: what the agent wrote with its own tool, and what its answer names
 * after it ran something that may have made them. Whether they are there the caller asks the computer.
 */
export function madeFiles(messages: readonly SessionMessageInfo[]) {
  const turn = messages.slice(messages.findLastIndex((message) => message.type === "user") + 1)
  const parts = turn.flatMap((message) => (message.type === "assistant" ? message.content : []))

  const calls = parts.flatMap((part) => {
    if (part.type !== "tool" || part.state.status !== "completed") return []

    if (part.name !== "execute") return [{ name: toolName(part.name), input: part.state.input }]

    return [
      { name: "execute", input: {} },
      ...collapseExecuteCalls(part).map((call) => ({ name: toolName(call.tool), input: call.input })),
    ]
  })

  const wrote = calls.flatMap(({ name, input }) => {
    const path = name === "write" && (input.path ?? input.filePath)

    return typeof path === "string" && SHOWN.test(path) ? [path] : []
  })

  const answer = parts.findLast((part) => part.type === "text")
  const ran = calls.some((call) => call.name === "shell" || call.name === "execute")

  const named =
    ran && answer?.type === "text"
      ? Array.from(
          answer.text.replace(/\bhttps?:\/\/[^\s)>\]]+/gi, " ").matchAll(NAMED),
          (match) => match[1] ?? match[2] ?? match[3],
        ).filter((path): path is string => !!path && !/^[a-z][\w+.-]+:\/\//i.test(path) && !path.startsWith("//"))
      : []

  const known = new Map<string, string>()

  // The tool's own path is the full one; the answer names the same file short.
  for (const path of [...wrote, ...named])
    if (!noise(path) && !known.has(lastName(path))) known.set(lastName(path), path)

  return [...known.values()].slice(0, 6)
}

/** `Report.xlsx` is XLSX. */
export const fileKind = (path: string) => (/\.([a-z0-9]{1,5})$/i.exec(path)?.[1] ?? "").toUpperCase()

export const fileName = lastName
