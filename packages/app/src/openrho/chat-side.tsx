import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  useContext,
  type ParentProps,
} from "solid-js"
import { Schema } from "effect"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { Persistence } from "@/runtime/persistence/schema"
import { ServerConnection } from "@/runtime/server/registry"
import type { DraftTab } from "@/shell/tabs/tabs"
import { isRetryableCatalogError } from "@/providers/catalog/retry"
import { useAboutYou } from "./about-you-context"
import { startSide, turnsToCode, type Side } from "./chat-side-model"

const Stored = Persistence.struct({
  side: Persistence.optional(Schema.Literals(["chat", "code"])),
  // Pressed by the person, against a side the app started on or a chat turned it to.
  pressed: Persistence.optional(Schema.Boolean),
  // The agent of their own the person talks to in Chat; without one it is Rho.
  agent: Persistence.optional(Schema.String),
  // The model last picked in Chat with Rho. Code has its own.
  model: Persistence.optional(Schema.Struct({ providerID: Schema.String, modelID: Schema.String })),
  // The same for each agent of their own, by its id.
  models: Persistence.optional(
    Schema.Record(Schema.String, Schema.Struct({ providerID: Schema.String, modelID: Schema.String })),
  ),
})

/** How long the first start waits to learn who this is. After it, somebody unknown keeps what the app always was. */
const KNOWN_WITHIN_MS = 10_000

/** A chat on screen; the new chat of a side is none. */
type OpenChat = { readonly server: ServerConnection.Key; readonly sessionId: string }

type ChatModel = { readonly providerID: string; readonly modelID: string }

export type ChatSideValue = {
  /** The side the window is on. */
  side: () => Side
  /** Whether that is settled. Until then no new chat opens, or it would be one of the wrong side. */
  known: () => boolean
  /** The person pressed a side. */
  press: (side: Side) => void
  /** The window follows what is on screen: a chat, or without one the new chat of that side. */
  follow: (side: Side, chat?: OpenChat) => void
  /** The chat last on screen on this side. */
  left: (side: Side) => OpenChat | undefined
  /** Whether this person already had chats before this version, which keeps them on the Code side. */
  note: (workedBefore: boolean) => void
  /** The side an answer of the first minute turned the window to. */
  turned: () => Side | undefined
  /** The model last picked in Chat with this agent of the person's own, or with Rho, for the next new chat. */
  model: (agent?: string) => ChatModel | undefined
  pick: (model: ChatModel, agent?: string) => void
  /** The agent of the person's own that new chats of Chat are with. */
  agent: () => string | undefined
  talkTo: (agent: string | undefined) => void
}

// Without the frame (a narrow window, a test, a lab page) there is one side, as before.
const Fallback: ChatSideValue = {
  side: () => "code",
  known: () => true,
  press: () => {},
  follow: () => {},
  left: () => undefined,
  note: () => {},
  turned: () => undefined,
  model: () => undefined,
  pick: () => {},
  agent: () => undefined,
  talkTo: () => {},
}

const Context = createContext<ChatSideValue>(Fallback)

export const useChatSide = () => useContext(Context)

/**
 * The fields of a new chat of this side. A Chat chat stands in the server's own folder with no folder to pick: its own
 * folder is made when the first thing is sent.
 */
export function newChatDraft(
  side: Side,
  server: ServerConnection.Key,
  directory: string,
): Omit<DraftTab, "type" | "draftID"> {
  if (side === "chat") return { server, directory, noFolder: true, chat: true }

  return { server, directory }
}

/**
 * Chat beside Code. The person's choice is kept on this computer; until they press one, their answers decide: a
 * developer, or somebody who already had chats, is working already, and everybody else starts in Chat.
 */
export function ChatSideProvider(props: ParentProps) {
  const about = useAboutYou()
  const [state, setState, , ready] = persisted(Persist.global("openrho-side"), Stored, {})
  const [workedBefore, setWorkedBefore] = createSignal<boolean>()
  const [late, setLate] = createSignal(false)
  const [turned, setTurned] = createSignal<Side>()
  // For this window only: after a restart the app opens what it had open anyway.
  const left = new Map<Side, OpenChat | undefined>()
  const timer = setTimeout(() => setLate(true), KNOWN_WITHIN_MS)
  onCleanup(() => clearTimeout(timer))

  /** Undefined until the answers are read, also when the call for them failed; null when there are none to read. */
  const role = () => {
    const answers = about.snapshot()

    if (answers) return answers.profile?.role ?? null

    if (about.unavailable()) return null
    const failed = about.error()

    return failed && !isRetryableCatalogError(failed) ? null : undefined
  }

  const started = createMemo<Side | undefined>((before) => {
    if (before) return before

    return startSide({ role: role(), workedBefore: workedBefore(), late: late() })
  })

  const saved = () => (ready() ? state.side : undefined)

  createEffect(
    on(role, (now, before) => {
      if (state.pressed || !turnsToCode({ now, before, side: saved() ?? started(), workedBefore: workedBefore() }))
        return
      setState("side", "code")
      setTurned("code")
    }),
  )

  const value: ChatSideValue = {
    side: () => saved() ?? started() ?? "code",
    known: () => ready() && (saved() ?? started()) !== undefined,
    press: (next) => setState({ side: next, pressed: true }),
    left: (of) => left.get(of),
    follow: (next, chat) => {
      left.set(next, chat)

      if (state.side === next) return
      // Until a side is kept, the one the app started on is kept only when the answers say the same. After a wait
      // without one it is a guess, and the next start asks again.
      const guess = next !== startSide({ role: role(), workedBefore: workedBefore(), late: false })

      if (state.side === undefined && next === started() && guess) return
      setState("side", next)
    },
    note: (before) => {
      if (workedBefore() === undefined) setWorkedBefore(before)
    },
    turned,
    model: (agent) => (ready() ? (agent === undefined ? state.model : state.models?.[agent]) : undefined),
    pick: (model, agent) =>
      agent === undefined
        ? setState("model", { ...model })
        : setState("models", { ...state.models, [agent]: { ...model } }),
    agent: () => (ready() ? state.agent : undefined),
    talkTo: (agent) => setState("agent", agent),
  }

  return <Context.Provider value={value}>{props.children}</Context.Provider>
}
