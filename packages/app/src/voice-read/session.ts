import { createEffect, createMemo, on, onCleanup, useContext } from "solid-js"
import { Option, Schema } from "effect"
import { createSimpleContext } from "@openrho/ui/context"
import type { Agent } from "@openrho/schema/agent"
import type { SessionMessageInfo } from "@openrho/client/promise"
import type { ServerConnection } from "@/runtime/server/registry"
import { useData } from "@/runtime/server/current"
import { useSettings } from "@/settings/model"
import { talking } from "@/voice/live"
import { preferredVoice } from "./choice"
import { useReader } from "./context"
import { createSpokenText } from "./text"
import { textParts } from "./parts"
import { initialReadQueue, transitionReadQueue, type ReadQueueEvent } from "./queue-machine"

const decodeSkillInput = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.String }))

function skillID(message: SessionMessageInfo) {
  if (message.type !== "assistant") return
  const part = message.content.findLast((part) => part.type === "tool" && part.name === "skill")

  if (part?.type !== "tool") return

  return Option.match(decodeSkillInput(part.state.input), {
    onNone: () => undefined,
    onSome: (input) => input.id,
  })
}

/** Automatic reading for the chat in front. There is one instance per routed session and one window reader. */
const reading = createSimpleContext({
  name: "SessionReader",
  gate: false,
  init: (props: { server: ServerConnection.Key; directory: () => string; sessionID: () => string | undefined }) => {
    const data = useData()
    const settings = useSettings()
    const reader = useReader().reader

    const preference = () => {
      const id = props.sessionID()

      return id ? settings.voice.chat(props.server, id) : undefined
    }

    // A live talk speaks for itself.
    const enabled = createMemo(() => !!reader && !talking() && (preference()?.read ?? settings.voice.readAloud()))
    let queue = initialReadQueue
    let utterance = 0
    // Stopped by the person: quiet until the next question.
    let quiet = false

    const dispatch = (event: ReadQueueEvent) => {
      if (!reader) return
      const next = transitionReadQueue(queue, event)
      queue = next.state

      for (const effect of next.effects) {
        if (effect.type === "stop") {
          reader.stop()
          continue
        }

        const item = effect.item

        // Under the name the reply's Listen bar has, so the bar shows it, stops it and goes on where it paused.
        void reader.read(item.message, item.text, item.voice).then(() => {
          if (queue.type === "idle" || queue.current.id !== item.id) return

          if (reader.heard() === item.message) return dispatch({ type: "settled", id: item.id })
          // Stopped, failed, or another reading was asked for: that one goes on, this answer does not.
          quiet = true
          queue = initialReadQueue
        })
      }
    }

    const silence = () => {
      quiet = true
      dispatch({ type: "silence" })
    }

    const messages = () => {
      const id = props.sessionID()

      return id ? data.session.message.list(id) : []
    }

    const question = createMemo(() => messages().findLast((message) => message.type === "user"))
    let count = 0
    let since = Date.now()
    let skill: string | undefined
    let parts = new Map<string, ReturnType<typeof createSpokenText>>()
    let known = new Set<string>()

    const begin = () => {
      count++
      skill = undefined
      quiet = false
      dispatch({ type: "silence" })
    }

    createEffect(
      on([props.sessionID, enabled], () => {
        since = Date.now()
        parts = new Map()
        known = new Set()
        begin()
      }),
    )
    createEffect(on(() => question()?.id, begin, { defer: true }))

    // What stands in the answers to the last question now. It is read here, so every new word comes by.
    const answers = createMemo(() => {
      if (!enabled()) return []
      const asked = question()?.time.created

      if (asked === undefined) return []

      return messages().flatMap((message) =>
        message.type === "assistant" && message.time.created >= asked
          ? [
              {
                id: message.id,
                agent: message.agent,
                skill: skillID(message),
                over: message.time.completed,
                tools: message.content.some((part) => part.type === "tool"),
                texts: textParts(message),
              },
            ]
          : [],
      )
    })

    createEffect(
      on(answers, (list) => {
        for (const message of list) {
          skill = message.skill ?? skill
          // Finished before the chat was opened or the reading was switched on: that is history.
          const old = !known.has(message.id) && !!message.over && message.over < since
          known.add(message.id)

          for (const part of message.texts) {
            const stream = parts.get(part.key) ?? createSpokenText()
            parts.set(part.key, stream)
            const fresh = stream.push(part.text, part.over)

            if (old || quiet || (message.tools && !settings.voice.working())) continue
            const at = { directory: props.directory() }

            const voice = preferredVoice({
              chat: preference()?.voice,
              appAgent: settings.voice.agent(message.agent),
              fileAgent: data.location.agent.list(at)?.find((item) => item.id === message.agent)?.voice,
              skill: data.location.skill.list(at)?.find((item) => item.id === skill)?.voice,
            })

            for (const text of fresh)
              dispatch({
                type: "offer",
                item: { id: `${part.key}:${++utterance}`, message: part.key, question: count, text, voice },
              })
          }
        }
      }),
    )

    const visible = () => {
      if (document.visibilityState !== "hidden") return
      silence()
    }

    document.addEventListener("visibilitychange", visible)
    onCleanup(() => {
      document.removeEventListener("visibilitychange", visible)
      silence()
    })

    return {
      available: () => !!reader && !!props.sessionID(),
      enabled,
      preference,
      silence,
      setRead(value: boolean) {
        const id = props.sessionID()

        // The same as everywhere: nothing of its own to keep.
        if (id)
          settings.voice.setChat(props.server, id, { read: value === settings.voice.readAloud() ? undefined : value })
      },
      setVoice(value: Agent.Voice | undefined) {
        const id = props.sessionID()

        if (!id) return
        silence()
        settings.voice.setChat(props.server, id, { voice: value })
      },
    }
  },
})

export const { use: useSessionReader, provider: SessionReaderProvider } = reading

/** What stops the voice in this chat; nothing where the message box stands without a chat. */
export function useSilence() {
  const value = useContext(reading.context)

  return () => value?.silence()
}
