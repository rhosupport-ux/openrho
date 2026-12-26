import type { ExperimentalRhobearRemoteChatGetOutput } from "@openrho/client/promise"
import { Plugin } from "@openrho/plugin/tui"
import { renderUnicodeCompact } from "@openrho/util/qr"
import { RGBA } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, on, onCleanup, Show } from "solid-js"
import { createStore, reconcile } from "solid-js/store"
import { useTheme } from "../../context/theme"
import { DialogHeader, DialogLayout } from "../../ui/dialog"
import { DialogSelect } from "../../ui/dialog-select"
import { Link } from "../../ui/link"
import { errorMessage } from "../../util/error"

type Chat = NonNullable<ExperimentalRhobearRemoteChatGetOutput>

/** The sign looks again this often: the person can end it elsewhere, and the connection can drop. */
const LOOK_MS = 30_000
/** While the code is on screen: the account learns of this computer a moment after the first yes. */
const CODE_MS = 1_500
/** How long "Connecting" is the honest word before it is "no answer". */
const PATIENCE_MS = 20_000

// A camera reads dark on light. In the theme's own colors the code would be inside out on a light terminal.
const LIGHT = RGBA.fromInts(255, 255, 255)
const DARK = RGBA.fromInts(0, 0, 0)

const SIGN_IN = "Sign in to RHOBEAR first: /connect here, and in OpenRho on your phone."

/**
 * `/remote-control`: puts the open chat on the person's phone, beside this terminal, and shows the code that opens it
 * there. `/remote-control off` ends it. `/remote-control computer` is the desktop's switch for the whole computer.
 * Nothing leaves this computer before the yes, and the card says who carries it.
 */
function setup(context: Plugin.Context) {
  const [chats, setChats] = createStore<Record<string, Chat | undefined>>({})
  const computer = context.client.experimental.rhobear.remote
  const api = computer.chat
  const keep = (sessionID: string, chat: Chat | null) => {
    setChats(sessionID, reconcile(chat ?? undefined))
    return chat
  }
  const read = (sessionID: string) => api.get({ sessionID }).then((chat) => keep(sessionID, chat))
  const change = (sessionID: string, open: boolean) =>
    api.update({ sessionID, open }).then((chat) => keep(sessionID, chat))

  const say = (message: string, variant: "info" | "success" | "warning" = "info") =>
    context.ui.toast.show({ message, variant })
  const failed = (error: unknown) => context.ui.toast.show({ message: errorMessage(error), variant: "error" })

  const code = (sessionID: string) => {
    context.ui.dialog.show(() => <RemoteCode chat={() => chats[sessionID]} read={() => read(sessionID)} />)
    context.ui.dialog.set({ size: "large", centered: true })
  }

  const ask = (sessionID: string) => {
    context.ui.dialog.show(() => (
      <RemoteCard
        answer={(yes) => {
          context.ui.dialog.clear()
          if (!yes) return
          void change(sessionID, true).then((chat) => (chat ? code(sessionID) : say(SIGN_IN, "warning")), failed)
        }}
      />
    ))
  }

  const here = () => {
    const route = context.ui.router.current()
    return route.type === "session" ? route.sessionID : undefined
  }

  const letIn = async () => {
    if (!(await computer.update({ enabled: true }))) return say(SIGN_IN, "warning")
    const sessionID = here()
    if (!sessionID) return say("Your phone can reach this computer now, under Machines in OpenRho.", "success")
    await read(sessionID)
    code(sessionID)
  }

  /** The whole computer: every chat and project, as the switch under Machines on the desktop. */
  const whole = async (off: boolean) => {
    const now = await computer.get()
    if (!now) return say(SIGN_IN, "warning")
    if (!off) {
      if (now.enabled) return say("Your phone reaches this whole computer. /remote-control computer off ends it.")
      return context.ui.dialog.show(() => (
        <RemoteCard
          whole
          answer={(yes) => {
            context.ui.dialog.clear()
            if (yes) void letIn().catch(failed)
          }}
        />
      ))
    }
    if (!now.enabled) return say("Your phone does not reach this whole computer.")
    await computer.update({ enabled: false })
    // It ends the chats that were let in one by one, too.
    say("Off. Your phone no longer reaches this computer, nor a single chat on it.", "success")
    const sessionID = here()
    if (sessionID) await read(sessionID).catch(() => undefined)
  }

  const run = async (input?: string) => {
    const word = input?.trim().toLowerCase().replace(/\s+/g, " ") ?? ""
    if (word === "computer" || word === "computer on") return whole(false)
    if (word === "computer off") return whole(true)
    const route = context.ui.router.current()
    if (route.type !== "session")
      return say("Open a chat first. Then /remote-control puts it on your phone.", "warning")
    if (word !== "" && word !== "on" && word !== "off")
      return say(
        "Alone it puts this chat on your phone. Add off to end that, or computer for this whole computer.",
        "warning",
      )
    const { sessionID } = route
    const chat = await read(sessionID)
    if (!chat) return say(SIGN_IN, "warning")
    if (word !== "off") return chat.open ? code(sessionID) : ask(sessionID)
    if (chat.whole)
      return say("Still on: your phone reaches this whole computer. /remote-control computer off ends that.", "warning")
    if (!chat.open) return say("This chat is not on your phone.")
    const after = await change(sessionID, false)
    say(
      after?.others
        ? `Off. ${others(after.others)} still on your phone.`
        : "Off. This chat is no longer on your phone.",
      "success",
    )
  }

  context.ui.slot({
    append: "app",
    render() {
      context.keymap.layer(() => ({
        mode: "global",
        commands: [
          {
            id: "session.remote",
            title: "Put this chat on your phone",
            description: "Go on with this chat on your phone; off ends it; computer for everything",
            group: "Session",
            palette: true,
            slash: { name: "remote-control", arguments: true },
            run: (input?: string) => run(input).catch(failed),
          },
        ],
      }))
      return null
    },
  })

  context.ui.slot({
    append: "prompt.footer",
    render: (props) => (
      <Show when={props.sessionID}>
        {(sessionID) => (
          <RemoteSign
            context={context}
            sessionID={sessionID()}
            chat={chats[sessionID()]}
            read={(id) => void read(id).catch(() => undefined)}
            open={() => code(sessionID())}
          />
        )}
      </Show>
    ),
  })
}

const rows = (link: string) => renderUnicodeCompact(link, { border: 1 }).split("\n")
const others = (count: number) => (count === 1 ? "1 other chat is" : `${count} other chats are`)

/** Asked before anything leaves this computer. Only Tab walks to the yes and only Enter gives it. */
export function RemoteCard(props: { whole?: boolean; answer: (yes: boolean) => void }) {
  return (
    <DialogSelect<string>
      title={props.whole ? "Let your phone reach this whole computer?" : "Put this chat on your phone?"}
      asks
      footerHints={[{ title: "next answer", label: "tab" }]}
      renderFilter={false}
      flat={true}
      facts={{
        title: "What that means",
        lines: [
          "• It goes through your RHOBEAR account.",
          "• Our server carries it, and can read what passes.",
          ...(props.whole
            ? [
                "• Every chat and project here, new ones too.",
                "• Your phone can read, write and answer in all.",
                "• Until /remote-control computer off.",
              ]
            : [
                "• Your phone can read, write and answer here.",
                "• Only this chat, and the files in its folder.",
                "• Until you type /remote-control off.",
              ]),
        ],
      }}
      options={[
        { value: "no", title: "No", description: "it stays on this computer", onSelect: () => props.answer(false) },
        {
          value: "yes",
          title: props.whole ? "Yes, everything here" : "Yes, this chat",
          description: props.whole ? undefined : "here and there at once",
          onSelect: () => props.answer(true),
        },
      ]}
    />
  )
}

/** The code the phone's camera reads. It names the chat and is no key: only a phone of the same account gets in. */
export function RemoteCode(props: { chat: () => Chat | undefined; read: () => Promise<unknown> }) {
  const theme = useTheme().surface("dialog")
  const dimensions = useTerminalDimensions()
  const [state, setState] = createStore({ late: false })
  let timer: ReturnType<typeof setTimeout> | undefined
  let gone = false
  const look = () => {
    timer = setTimeout(
      () =>
        void props
          .read()
          .catch(() => undefined)
          .finally(() => {
            if (!gone) look()
          }),
      CODE_MS,
    )
  }
  look()
  const patience = setTimeout(() => setState("late", true), PATIENCE_MS)
  onCleanup(() => {
    gone = true
    clearTimeout(timer)
    clearTimeout(patience)
  })
  const horizontal = createMemo(() => dimensions().width >= 76)
  const status = () => {
    if (!props.chat()?.open)
      return { text: "This chat is no longer on your phone.", fg: theme.text.feedback.warning.base }
    if (props.chat()?.online)
      return { text: "Connected. Your phone can open it now.", fg: theme.text.feedback.success.base }
    if (!state.late) return { text: "Connecting…", fg: theme.text.muted }
    return {
      text: "Your RHOBEAR account does not answer right now. We keep trying.",
      fg: theme.text.feedback.warning.base,
    }
  }
  const content = () => (
    <box flexDirection={horizontal() ? "row" : "column"} gap={2}>
      <box width={horizontal() ? 30 : "100%"} flexShrink={0} gap={1}>
        <text fg={theme.text.base} wrapMode="word">
          Scan this with your phone, signed in to the same RHOBEAR account.
        </text>
        <text fg={status().fg} wrapMode="word">
          {status().text}
        </text>
        <text fg={theme.text.muted} wrapMode="word">
          {props.chat()?.whole
            ? "Your phone reaches every chat on this computer. End it with /remote-control computer off."
            : "You can both write. End it with /remote-control off."}
        </text>
        <Show when={props.chat()?.others}>
          {(count) => (
            <text fg={theme.text.muted} wrapMode="word">
              {others(count())} on your phone too.
            </text>
          )}
        </Show>
        <text fg={theme.text.muted} wrapMode="word">
          If your phone does not open it, update OpenRho there.
        </text>
      </box>
      <Show when={props.chat()?.open ? props.chat()?.link : undefined}>
        {(link) => (
          <box flexShrink={0}>
            <text fg={LIGHT} bg={DARK} wrapMode="none">
              {rows(link()).slice(0, -1).join("\n")}
            </text>
            {/* Only the upper half of the last row is part of the code. */}
            <text fg={LIGHT} wrapMode="none">
              {rows(link()).at(-1)}
            </text>
            <Show when={!horizontal()}>
              <Link href={link()} fg={theme.text.muted}>
                {link()}
              </Link>
            </Show>
          </box>
        )}
      </Show>
    </box>
  )

  return (
    <DialogLayout header={<DialogHeader title="This chat on your phone" />}>
      <Show
        when={dimensions().height >= (horizontal() ? 24 : 40)}
        fallback={
          <scrollbox height={Math.max(6, dimensions().height - 8)} scrollbarOptions={{ visible: false }}>
            {content()}
          </scrollbox>
        }
      >
        {content()}
      </Show>
    </DialogLayout>
  )
}

/** Under the box for as long as the phone reaches this chat by itself; a press shows the code again. */
function RemoteSign(props: {
  context: Plugin.Context
  sessionID: string
  chat: Chat | undefined
  read: (sessionID: string) => void
  open: () => void
}) {
  const dimensions = useTerminalDimensions()
  createEffect(on(() => props.sessionID, props.read))
  onCleanup(props.context.data.on("server.connected", () => props.read(props.sessionID)))
  const shown = createMemo(() => props.chat?.open === true && !props.chat.whole)
  createEffect(() => {
    if (!shown()) return
    const timer = setInterval(() => props.read(props.sessionID), LOOK_MS)
    onCleanup(() => clearInterval(timer))
  })
  return (
    <Show when={shown()}>
      <text
        fg={
          props.chat?.online === false ? props.context.theme.text.feedback.warning.base : props.context.theme.text.base
        }
        wrapMode="none"
        flexShrink={0}
        onMouseUp={props.open}
      >
        {dimensions().width < 80
          ? "▯ phone"
          : props.chat?.online === false
            ? "▯ phone not connected"
            : "▯ on your phone"}
      </text>
    </Show>
  )
}

export default Plugin.define({ id: "openrho.prompt.remote", setup })
