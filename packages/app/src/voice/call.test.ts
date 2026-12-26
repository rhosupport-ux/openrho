import { expect, test } from "bun:test"
import type { OpenRhoEvent, SessionInfo, SessionMessageInfo } from "@openrho/client/promise"
import type { Platform } from "@/runtime/platform/platform"
import type { ServerCtx } from "@/runtime/server/runtime"
import { createVoiceCall } from "./call"
import { transitionVoiceCall, createVoiceCallState, type VoiceCallEvent } from "./call-machine"

const chat = { id: "ses_main", title: "Shop", location: { directory: "/shop" } } as unknown as SessionInfo

function setup() {
  const listeners = new Map<string, Set<(event: OpenRhoEvent) => void>>()
  const history: SessionMessageInfo[] = []
  const spoken: string[] = []
  const prompts: string[] = []

  const ctx = {
    sdk: {
      api: {
        session: { get: async () => chat },
        message: { list: async () => ({ data: history.toReversed(), cursor: {} }) },
      },
      event: {
        on: (type: string, listen: (event: OpenRhoEvent) => void) => {
          const all = listeners.get(type) ?? new Set<(event: OpenRhoEvent) => void>()
          all.add(listen)
          listeners.set(type, all)

          return () => all.delete(listen)
        },
      },
    },
    data: {
      session: {
        status: () => "idle",
        get: (id: string) => (id === chat.id ? chat : undefined),
        remember: () => {},
        prompt: async (input: { id: string; text: string }) => {
          prompts.push(input.id)
          history.push({ id: input.id, type: "user", text: input.text } as unknown as SessionMessageInfo)
        },
      },
      location: { model: { list: () => [] } },
    },
  } as unknown as ServerCtx

  let state = createVoiceCallState<ServerCtx>()

  const dispatch = (event: VoiceCallEvent<ServerCtx>) => {
    state = transitionVoiceCall(state, event).state
  }

  dispatch({
    type: "start",
    server: "here" as never,
    ctx,
    session: { id: chat.id, title: chat.title },
    transport: { type: "session" },
  })

  const call = createVoiceCall({
    ctx,
    platform: {} as Platform,
    open: async () => {},
    tabs: () => [],
    call: () => state,
    dispatch,
    transport: { type: "session" },
    speak: (_key, text) => spoken.push(text),
    words: {
      cannotSee: "This AI cannot see pictures. Pick another one in Settings, Voice.",
      beside: (line) => line,
    },
  })

  return {
    call,
    spoken,
    prompts,
    attempt: () => ("attempt" in state ? state.attempt : 0),
    answer(text: string) {
      history.push(
        {
          id: `msg_${history.length}`,
          type: "assistant",
          content: [{ type: "text", text }],
          time: { created: 1, completed: 2 },
        } as unknown as SessionMessageInfo,
        { id: `idle_${history.length}`, type: "idle", outcome: "succeeded" } as unknown as SessionMessageInfo,
      )
      listeners
        .get("session.execution.succeeded")
        ?.forEach((listen) => listen({ data: { sessionID: chat.id } } as unknown as OpenRhoEvent))
    },
  }
}

const until = async (done: () => boolean, ms: number) => {
  const end = Date.now() + ms

  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20))
}

test("what is said gets its answer spoken, once the person is quiet", async () => {
  const run = setup()
  await run.call.connect(run.attempt(), { id: chat.id, title: chat.title }, false)
  run.call.activate(run.attempt())
  run.call.say(run.attempt(), "How is the shop?")
  await until(() => run.prompts.length === 1, 500)
  run.answer("Seven mugs sold.")

  // They went on talking: the answer waits.
  run.call.sounds(run.attempt(), true, false)
  await until(() => run.spoken.length > 0, 700)
  expect(run.spoken).toEqual([])

  run.call.sounds(run.attempt(), false, false)
  await until(() => run.spoken.length > 0, 4_000)
  expect(run.spoken).toEqual(["Seven mugs sold."])
  await run.call.dispose()
})
