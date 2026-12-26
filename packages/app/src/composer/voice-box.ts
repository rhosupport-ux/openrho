import { onCleanup, onMount } from "solid-js"
import type { DictationControl } from "@/dictation/control"
import { usePluginAttachment } from "@/runtime/plugin/attachment"
import { useData } from "@/runtime/server/current"
import type { ComposerModel } from "./model"

/** Offers this question box and its chat to plugins that talk with the person (`ctx.voice`). */
export function useVoiceBox(input: {
  model: ComposerModel
  dictation: DictationControl
  sessionID: () => string | undefined
}) {
  const dictation = input.dictation?.dictation

  if (!dictation) return
  const plugins = usePluginAttachment()
  const data = useData()

  const firstWords = (sessionID: string) => {
    const message = data.session.message.list(sessionID).find((message) => message.type === "user")

    return message?.type === "user" ? message.text.trim() : undefined
  }

  const reply = (sessionID = "") => {
    const message = data.session.message.list(sessionID).findLast((message) => message.type === "assistant")

    if (message?.type !== "assistant" || !message.time.completed || message.error) return

    const text = message.content
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n")
      .trim()

    return text ? { id: message.id, text } : undefined
  }

  onMount(() => {
    onCleanup(
      plugins.voice.show({
        // Never in shell mode: spoken words must not run as a command.
        visible: () => input.model.mode() !== "shell" && input.model.dictation.visible(),
        listen: dictation.start,
        finish: dictation.complete,
        drop: dictation.drop,
        listening: dictation.busy,
        level: dictation.level,
        waiting() {
          const phase = dictation.phase()

          return phase.type === "downloading" ? { done: phase.done, total: phase.total } : undefined
        },
        trouble: () => ["downloaded", "failed"].includes(dictation.phase().type),
        text: input.model.dictation.text,
        canSend: input.model.canSubmit,
        send: () => void input.model.submit(),
        working: () => !!input.model.view.submit.working?.(),
        follow(words) {
          const here = input.sessionID()
          // A blank page's question opens a chat: the one that was not there and starts with these words.
          const known = new Set(here ? [] : data.session.list().map((session) => session.id))

          const id = () =>
            here ??
            data.session.list().find((session) => !known.has(session.id) && firstWords(session.id) === words.trim())?.id

          return {
            working: () => data.session.status(id() ?? "") === "running",
            reply: () => reply(id()),
          }
        },
      }),
    )
  })
}
