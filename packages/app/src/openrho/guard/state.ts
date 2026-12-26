import { arrived } from "@/openrho/arrived"
import type { GuardChoice, GuardState } from "@openrho/client/promise"
import { createEffect, createResource, createSignal, on, onCleanup, type Accessor } from "solid-js"
import type { ServerSDK } from "@/runtime/server/client"

export type { GuardChoice, GuardState }

export const HOUR = 60 * 60_000

/** What holds in a chat, or for every chat when none is named. Undefined on an older engine that knows no choice. */
export function useGuard(sdk: Accessor<ServerSDK | undefined>, sessionID: Accessor<string | undefined>) {
  const [state, actions] = createResource(
    () => {
      const server = sdk()

      return server && { server, sessionID: sessionID() }
    },
    async ({ server, sessionID }) => {
      const everywhere = () =>
        server.api.guard.get().then(
          (all) => all.state,
          () => undefined,
        )

      // A chat that is only being made has no choice of its own yet.
      return sessionID ? server.api.guard.chat({ sessionID }).catch(everywhere) : everywhere()
    },
  )

  createEffect(
    on(sdk, (server) => {
      if (server) onCleanup(server.event.on("guard.updated", () => void actions.refetch()))
    }),
  )

  const choose = async (input: { choice?: GuardChoice; everywhere?: boolean }) => {
    const server = sdk()

    if (!server) return
    const id = input.everywhere ? undefined : sessionID()

    const next = id
      ? await server.api.guard.chooseChat({ sessionID: id, choice: input.choice })
      : await server.api.guard.choose(input.choice ?? { mode: "big" })

    // The chat's own choice would hide the one just made for everything.
    if (input.everywhere && sessionID() && arrived(state)?.from === "chat")
      await server.api.guard.chooseChat({ sessionID: sessionID()! })
    actions.mutate(next)
    void actions.refetch()
  }

  /** The orange sign's tap: it asks for big things again, wherever "Just go" came from. */
  const stop = () => choose({ choice: { mode: "big" }, everywhere: arrived(state)?.from !== "chat" })

  /** The engine has answered, also when it knows no choice. */
  const settled = () => !["unresolved", "pending"].includes(state.state)

  return { state: () => arrived(state), settled, choose, stop }
}

/** The time, again every second, while something on screen counts. */
export function useNow(every = 1000) {
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), every)
  onCleanup(() => clearInterval(timer))

  return now
}

/** 0:12, 4:05, 1:02:40. */
export function clockTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  const shown = parts[0] ? parts : parts.slice(1)

  return shown.map((part, index) => (index ? String(part).padStart(2, "0") : String(part))).join(":")
}
