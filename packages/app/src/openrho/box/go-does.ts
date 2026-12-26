/**
 * What the round button does: it starts a talk only while there is nothing at all to send. While the chat works Stop
 * has a button of its own beside it; only where nobody can talk does the round one stop.
 */
export const goDoes = (working: boolean, something: boolean, talk: boolean) => {
  if (something) return "send" as const

  if (talk) return "talk" as const

  return working ? ("stop" as const) : ("send" as const)
}

/** Whether Stop stands beside the round button: always while the chat works, unless the round button is Stop itself. */
export const stopBeside = (working: boolean, something: boolean, talk: boolean) =>
  working && goDoes(working, something, talk) !== "stop"
