import { goOnTerminal, terminalWith, type GoOnProgram, type GoOnTerminal } from "./model"

export type GoOnTerminalInput = {
  sessionID: string
  command: string
  args: string[]
  cwd: string
  title: string
  env: Record<string, string>
}

/** Everything a start does outside the chat. Nothing here writes a message into it. */
export type GoOnApi = {
  handover: (sessionID: string) => Promise<{ path: string }>
  createTerminal: (input: GoOnTerminalInput) => Promise<{ readonly id: string }>
  openPanel: (terminalID: string) => void
  copy: (text: string) => Promise<void>
  remember: (id: GoOnProgram["id"]) => void
}

export type GoOnResult = { ok: true; clipboard: boolean } | { ok: false; error: unknown }

/**
 * Writes the hand-over, starts the program unchanged in the chat's folder with the sentence as its first message
 * where the program takes one, opens its tab beside the chat, and remembers that the program was started.
 */
export async function goOnIn(
  api: GoOnApi,
  input: { sessionID: string; cwd: string; program: GoOnProgram; onWrote?: () => void },
): Promise<GoOnResult> {
  try {
    const { path } = await api.handover(input.sessionID)
    const plan = goOnTerminal(input.program, path)
    input.onWrote?.()

    return await open(api, input, plan)
  } catch (error) {
    return { ok: false, error }
  }
}

/** Starts the program unchanged in a new chat's folder, with the person's own words as its first message. */
export async function startIn(
  api: Omit<GoOnApi, "handover">,
  input: { sessionID: string; cwd: string; program: GoOnProgram; words: string },
): Promise<GoOnResult> {
  try {
    return await open(api, input, terminalWith(input.program, input.words))
  } catch (error) {
    return { ok: false, error }
  }
}

async function open(
  api: Omit<GoOnApi, "handover">,
  input: { sessionID: string; cwd: string; program: GoOnProgram },
  plan: GoOnTerminal,
): Promise<GoOnResult> {
  // The sentence is put where the person will paste it before the program opens without one.
  if (plan.clipboard) await api.copy(plan.clipboard)
  const terminal = await api.createTerminal({
    sessionID: input.sessionID,
    command: plan.command,
    args: plan.args,
    cwd: input.cwd,
    title: input.program.name,
    env: {},
  })
  api.remember(input.program.id)
  api.openPanel(terminal.id)

  return { ok: true, clipboard: !!plan.clipboard }
}
