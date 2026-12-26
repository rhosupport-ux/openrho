export * as Ssh from "./ssh.js"

import type { Terminals } from "@openrho/schema/terminals"

/** One word for the person's shell: a quote and a backslash stand outside the quotes, where fish reads them as sh does. */
const quote = (text: string) => `'${text.replace(/['\\]/g, (letter) => `'\\${letter}'`)}'`

// These stand before the person's own ssh settings and win over them. `ask`: a machine seen for the first time shows
// its fingerprint and waits for a yes; one whose fingerprint is no longer the known one is refused, with no way on.
const OPTIONS = [
  "StrictHostKeyChecking=ask",
  "PasswordAuthentication=no",
  "KbdInteractiveAuthentication=no",
  "ForwardAgent=no",
  "ServerAliveInterval=15",
  "ServerAliveCountMax=3",
]

/** The line that opens a terminal on another machine: the computer's own ssh, its keys and the machines it knows. */
export function command(host: string, target: Pick<Terminals.Target, "tmux" | "command">) {
  const [, machine = host, port] = /^(.*?)(?::(\d+))?$/.exec(host) ?? []
  // The session goes on there when the line breaks, and the next time finds it again.
  const there = target.tmux
    ? ["tmux new-session -A -s", quote(target.tmux.session), ...(target.command ? [quote(target.command)] : [])].join(
        " ",
      )
    : target.command

  return [
    "exec ssh -t",
    ...OPTIONS.map((option) => `-o ${option}`),
    ...(port ? [`-p ${port}`] : []),
    `-- ${quote(machine)}`,
    ...(there ? [quote(there)] : []),
  ].join(" ")
}
