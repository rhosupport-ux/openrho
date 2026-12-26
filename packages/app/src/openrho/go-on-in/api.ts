import { SessionID } from "@openrho/schema/session-id"
import type { useServer } from "@/runtime/server/current"
import { writeClipboardText } from "@/openrho/clipboard"
import { askSide } from "@/openrho/side/asked"
import type { GoOnApi } from "./flow"
import { rememberProgram } from "./said"

type Ctx = ReturnType<typeof useServer>["ctx"]

/**
 * The start's work, against the computer the chat runs on. The chat itself is only read. `show` brings the chat to the
 * front, for a start from the list while another chat is open.
 */
export function goOnApi(ctx: Ctx, sessionID: string, show?: () => void): GoOnApi {
  return {
    handover: (id) => ctx.sdk.api.experimental.harness.handover({ sessionID: SessionID.make(id) }),
    createTerminal: (input) =>
      ctx.sdk.api.experimental.persistentPty.create({
        sessionID: SessionID.make(input.sessionID),
        command: input.command,
        args: input.args,
        cwd: input.cwd,
        title: input.title,
        env: input.env,
      }),
    openPanel: (terminalID) => {
      askSide(sessionID, `terminal:${terminalID}`)
      show?.()
    },
    copy: (text) => writeClipboardText(text),
    remember: (id) => rememberProgram(id),
  }
}
