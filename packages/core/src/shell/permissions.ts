export * as ShellPermissions from "./permissions.js"

import { Global } from "@openrho/util/global"
import { Effect, Result, Schema } from "effect"
import { FileAccess } from "../file-access.js"
import { PermissionPolicy } from "../permission/policy.js"
import { ShellParse } from "./parse.js"
import { ShellSelect } from "./select.js"

export class UnverifiableError extends Schema.TaggedError<UnverifiableError>()("ShellPermissions.UnverifiableError", {
  reason: Schema.String,
}) {
  override get message() {
    return `Portable shell scanner cannot analyze command: ${this.reason}. A shell deny rule is configured and the command cannot be checked against it; rewrite it without eval or other dynamic execution.`
  }
}

export const requests = Effect.fnUntraced(function* <E>(
  access: FileAccess.Interface,
  input: {
    readonly command: string
    readonly program: string
    readonly target: FileAccess.Target
    readonly once?: boolean
    /** What the command is for, in the agent's words. */
    readonly why?: string
    /** The agent's and session's policy, read only for a command the scanner can't analyze. */
    readonly policy: Effect.Effect<PermissionPolicy.Policy, E>
  },
) {
  const scanned = yield* Effect.result(
    ShellParse.scan(input.command, input.program, input.target.absolute, {
      // The server's home is where a local `~` points, which a bare `os.homedir()` can miss.
      home: input.target.environment.local ? Global.Path.home : null,
      path: input.target.environment.path,
    }),
  )
  const facts = {
    shell: {
      command: input.command,
      program: ShellSelect.name(input.program),
      folder: input.target.absolute,
      ...(input.target.machine === undefined ? {} : { machine: input.target.machine }),
    },
    ...(input.why === undefined ? {} : { why: input.why }),
  }
  if (Result.isFailure(scanned)) {
    // A deny pattern can't be matched against subcommands the scanner couldn't find.
    if (PermissionPolicy.hasDeny(yield* input.policy, "shell"))
      return yield* new UnverifiableError({ reason: scanned.failure.reason })
    // An unanalyzed command may reach any directory, so only rules allowing every directory settle it, and approval
    // is never saved as a pattern.
    return [
      { action: "external_directory", resources: ["*"], save: undefined },
      {
        action: "shell",
        resources: [input.command],
        save: undefined,
        metadata: { reason: scanned.failure.reason },
        facts,
      },
    ]
  }
  const parsed = scanned.success
  // Directory arguments are relative to the command's working directory on the same machine.
  const directories = yield* Effect.forEach(parsed.directories, (directory) =>
    access.resolve({ path: directory, base: input.target, kind: "directory" }),
  )
  const external = FileAccess.externalDirectoryRequest([input.target, ...directories])
  const command =
    parsed.commands.length > 0 || input.once
      ? {
          action: "shell",
          resources: parsed.commands.length > 0 ? parsed.commands.map((command) => command.resource) : [input.command],
          save: savable(parsed.commands),
          facts,
        }
      : undefined
  return [external, command].flatMap((request) =>
    request ? [{ ...request, save: input.once ? undefined : request.save }] : [],
  )
})

// Programs whose name says nothing about what they do: "ssh *" after a look would allow everything on that server.
const ANYTHING =
  /^(?:[\d&]*>|(?:\S*[\\/])?["']?(?:rm|rmdir|del|erase|rd|remove-item|ri|shred|dd|mkfs\S*|mv|move|move-item|ssh|scp|sftp|rsync|curl|wget|iwr|irm|invoke-\S+|bash|sh|zsh|dash|fish|ksh|cmd|pwsh|powershell|python[\d.]*|py|node|bun|deno|perl|ruby|php|osascript|sudo|doas|su|env|eval|exec|source|\.|xargs|find|git push|gh|npx|bunx|docker|podman|kubectl|chmod|chown|crontab|reg|schtasks)(?:\.exe)?["']?(?:\s|$))/i

/** What "always" keeps: such a program only as this very command, and never one that a pattern sign would widen. */
function savable(commands: readonly { readonly resource: string; readonly save: string }[]) {
  const patterns = commands.flatMap((command) => {
    if (!ANYTHING.test(command.save)) return [command.save]
    return /[*?]/.test(command.resource) ? [] : [command.resource]
  })
  return patterns.length === commands.length ? patterns : undefined
}
