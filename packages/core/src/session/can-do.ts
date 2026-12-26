export * as SessionCanDo from "./can-do.js"

import { toolExpression } from "@openrho/codemode"
import { Effect, Schema } from "effect"
import { CodeModeCatalog } from "../codemode/catalog.js"
import { Instructions } from "../instructions/index.js"
import { which } from "../util/which.js"

/** What a small model does not guess about where it is: the jobs it can do here, each with the call that does it. */

const PROGRAMS = ["ssh", "git", "gh", "node", process.platform === "win32" ? "python" : "python3", "docker", "rg", "grep"]

let found: ReadonlyArray<string> | undefined

/** The programs on this computer, looked up once per start. */
export const programs = () => (found ??= PROGRAMS.filter((name) => which(name) !== null))

/** Every tool Code Mode offers, as `namespace.name`. */
export const paths = (inventory: CodeModeCatalog.Inventory | undefined) =>
  inventory === undefined
    ? []
    : CodeModeCatalog.summarize(inventory).namespaces.flatMap((namespace) => namespace.tools)

export function render(input: {
  /** The tools this request can call directly, by the names the model is given. */
  readonly tools: ReadonlyArray<string>
  /** The tools that only work inside `execute`. */
  readonly scripted: ReadonlyArray<string>
  /** Empty when they are not known, as on a paired machine. */
  readonly programs: ReadonlyArray<string>
  readonly timezone: string
  readonly platform: string
}) {
  // One call, written the way this session has to make it; nothing when the tool is not there.
  const call = (path: string, args: object) => {
    const name = path.replaceAll(".", "_")
    if (input.tools.includes(name)) return `\`${name} ${JSON.stringify(args)}\``
    if (input.tools.includes("execute") && input.scripted.includes(path))
      return `in \`execute\`: \`return await ${toolExpression(path)}(${JSON.stringify(args)})\``
    return undefined
  }
  const shell = (args: object) => call("shell", args)
  const scripts = input.tools.includes("execute")
  // Full Code Mode has no grep tool of its own: the search goes through the shell, with a program that is here.
  const search = input.programs.includes("rg")
    ? "rg -n parseDate"
    : input.platform !== "win32" && input.programs.includes("grep")
      ? "grep -rn parseDate ."
      : input.programs.includes("git")
        ? "git grep -n parseDate"
        : undefined
  const read = call("webfetch", { url: "https://..." })
  // Code Mode's shell runs until the command exits, so there it is the script that goes to the background.
  const later = input.tools.includes("shell")
    ? shell({ command: "npm test", background: true })
    : scripts && input.scripted.includes("shell")
      ? // Small models put it inside tools.shell, where Code Mode has none: the example shows where it belongs.
        `call \`execute\` with "background": true beside "code", never inside tools.shell: \`${JSON.stringify({ background: true, code: 'return await tools.shell({"command":"npm test"})' })}\``
      : undefined
  const line = (want: string, use: string | undefined, rest = "") => (use ? [`- ${want} -> ${use}${rest}`] : [])

  const lines = [
    ...line(
      "Reminder or job that repeats",
      call("automation.create", {
        name: "Morning check",
        trigger: { type: "cron", cron: "0 7 * * *", tz: input.timezone },
        action: { type: "prompt", prompt: "What to do, told in full." },
      }),
      '. Once: trigger {"type":"at","at":"in 20 minutes"}.',
    ),
    ...line(
      "Look something up on the web",
      call("websearch", { query: "node 24 release date" }),
      read
        ? `, then ${read} to read one.`
        : scripts
          ? ', then in `execute`: `return (await fetch("https://...")).text()` to read one.'
          : "",
    ),
    ...line(
      "Find where something is in the project",
      call("grep", { pattern: "parseDate" }) ?? (search ? shell({ command: search }) : undefined),
    ),
    ...line(
      "Work on another computer",
      input.programs.includes("ssh")
        ? // Windows' own shell hands single quotes to the other side as they are.
          shell({ command: input.platform === "win32" ? 'ssh host "df -h"' : "ssh host 'df -h'" })
        : undefined,
      ". Never type a password.",
    ),
    ...line("Tests or a build that takes long", later, ". You are told when it ends."),
    ...line(
      "Only the person can decide",
      call("question", {
        questions: [
          { header: "Which", question: "Which one?", options: [{ label: "A", description: "The first" }] },
        ],
      }),
    ),
    ...line("A how-to from your skill list", call("skill", { id: "its-id" })),
    ...line("Mail, calendar or another app", call("connectors.list", { query: "mail" }), ". It says what can be added."),
    ...(input.tools.includes("shell") || input.scripted.includes("shell")
      ? line(
          "Programs on this computer",
          input.programs.filter((name) => name !== "ssh" && name !== "grep").join(", ") || undefined,
          input.programs.includes("git") ? ". Changed files: `git status --short`." : "",
        )
      : []),
  ]

  return lines.length === 0 ? undefined : ["# What you can do here", ...lines].join("\n")
}

export const make = (text: string | undefined) =>
  Instructions.make({
    key: Instructions.Key.make("core/can-do"),
    codec: Schema.toCodecJson(Schema.String),
    read: Effect.succeed(text ?? Instructions.removed),
    render: {
      initial: (current) => current,
      changed: (_previous, current) => `What you can do here has changed.\n${current}`,
      removed: () => "The list of what you can do here no longer applies.",
    },
  })
