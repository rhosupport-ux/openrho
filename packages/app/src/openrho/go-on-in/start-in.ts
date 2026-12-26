import { SessionID } from "@openrho/schema/session-id"
import { createResource, type Accessor } from "solid-js"
import type { ComposerStateTarget } from "@/composer/submission-state"
import { promptLength } from "@/composer/prompt-parts"
import type { Prompt } from "@/composer/state"
import { useLanguage } from "@/runtime/i18n/language"
import { useServer } from "@/runtime/server/current"
import { formatServerError } from "@/runtime/server/errors"
import { reach } from "@/runtime/server/reach"
import { showToast } from "@/shell/notifications/toast"
import { arrived } from "../arrived"
import { useT } from "../use-t"
import { goOnApi } from "./api"
import { startIn } from "./flow"
import { chatTitle, STARTED_IN, wordsFor, type GoOnProgram } from "./model"

/** A new chat that starts in another program found on its computer, instead of with one of OpenRho's agents. */
export type StartIn = {
  readonly programs: Accessor<readonly GoOnProgram[]>
  /** The one picked for this new chat; none, and OpenRho answers itself. */
  readonly current: Accessor<GoOnProgram | undefined>
  readonly pick: (id: GoOnProgram["id"] | undefined) => void
  /** Makes the chat and starts the program in its folder. The words come back to the box if that does not work. */
  readonly start: (program: GoOnProgram, prompt: Prompt) => Promise<void>
}

type Begun = { readonly id: string; readonly directory: string; readonly state: ComposerStateTarget }

export function createStartIn(input: {
  /** A chat of the Chat side has no folder and no terminal beside it. */
  chat: Accessor<boolean>
  state: ComposerStateTarget
  /** Makes the draft a chat, with what stands in the box still in it. */
  begin: () => Promise<Begun | undefined>
  /** Kept with the draft, so another tab and back does not forget it. */
  picked: Accessor<GoOnProgram["id"] | undefined>
  pick: (id: GoOnProgram["id"] | undefined) => void
}): StartIn {
  const t = useT()
  const language = useLanguage()
  const server = useServer()

  const [found] = createResource(
    () => (!input.chat() && reach(server.key).terminal ? server.key : undefined),
    () => server.ctx.sdk.api.experimental.harness.programs(),
  )

  // A list that could not be read offers nothing: the chat itself works without it.
  const programs = () => (found.error || input.chat() ? [] : (arrived(found)?.programs ?? []))
  const current = () => programs().find((program) => program.id === input.picked())

  return {
    programs,
    current,
    pick: input.pick,
    async start(program, prompt) {
      const ctx = server.ctx
      // It left the box as Send was pressed. The chat takes it along, and gives it up once the program has it.
      input.state.set(prompt, promptLength(prompt))

      if (prompt.some((part) => part.type === "image") || input.state.context.items().length) {
        showToast({
          variant: "error",
          title: t("openrho.startIn.files", { name: program.name }),
          description: t("openrho.startIn.files.text"),
        })

        return
      }

      const words = wordsFor(prompt)
      const chat = await input.begin()

      if (!chat) return
      const result = await startIn(goOnApi(ctx, chat.id), {
        sessionID: chat.id,
        cwd: chat.directory,
        program,
        words,
      })

      if (!result.ok) {
        showToast({
          variant: "error",
          title: t("openrho.startIn.failed", { name: program.name }),
          description: formatServerError(result.error, language.t),
        })

        return
      }

      chat.state.set([{ type: "text", content: "", start: 0, end: 0 }], 0)
      // No model reads this chat, so nobody else gives it a name.
      void ctx.sdk.api.session
        .update({
          sessionID: SessionID.make(chat.id),
          title: chatTitle(words),
          metadata: { ...ctx.data.session.get(chat.id)?.metadata, [STARTED_IN]: program.name },
        })
        .catch(() => undefined)

      if (result.clipboard)
        showToast({
          title: t("openrho.startIn.open", { name: program.name }),
          description: t("openrho.goOn.clipboard", { name: program.name }),
        })
    },
  }
}
