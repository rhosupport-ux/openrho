import { createSimpleContext } from "@openrho/ui/context"
import { useLocation, useNavigate } from "@solidjs/router"
import { createEffect, createMemo, createSignal, on, onCleanup, untrack } from "solid-js"
import type { SessionInfo } from "@openrho/client/promise"
import { usePlatform } from "@/runtime/platform/platform"
import { bytesToBase64 } from "@openrho/util/base64"
import { thisComputer } from "@/openrho/model"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection, serverName } from "@/runtime/server/registry"
import { sessionHref } from "@/shell/routes/session"
import { findSessionTab, sessionIDHasOpenTab, useTabs } from "@/shell/tabs/tabs"
import { useReader } from "@/voice-read/context"
import { preferredVoice } from "@/voice-read/choice"
import { useSettings } from "@/settings/model"
import { useT } from "@/openrho/use-t"
import { keepLevel, levelStore } from "./kept-levels"
import { createLines } from "./lines"
import { readPicture, type PictureTrouble, type ShownPicture } from "./shown"
import { lookAtWindow } from "./looking"
import { away, NEWS, setAway, setSize, setTalking, size, SOON_KEY, TALK_KEY } from "./live"
import { createSoonWords, saysSoon } from "./soon-words"
import { INITIAL_SOON_STATE, transitionSoon, type SoonEvent, type SoonState, type SoonWord } from "./soon"
import {
  INITIAL_CHATS_STATE,
  transitionChats,
  type ChatLine,
  type ChatNewsKind,
  type ChatsEvent,
  type ChatsState,
} from "./chats"
import type { createVoiceCall } from "./call"
import { nextLine, startedWith, type CallStart } from "./restart"
import type { Beside } from "./session-transport"
import {
  createVoiceCallState,
  type VoiceTransportChoice,
  isConnecting,
  transitionVoiceCall,
  voiceCallView,
  type VoiceCallEffect,
  type VoiceCallEvent,
} from "./call-machine"

export const {
  provider: VoiceProvider,
  use: useVoice,
  context: VoiceContext,
} = createSimpleContext({
  name: "Voice",
  init: () => {
    const platform = usePlatform()
    const navigate = useNavigate()
    const location = useLocation()
    const tabs = useTabs()
    const global = useGlobal()

    const settings = useSettings()
    const t = useT()
    const listening = useReader()
    const reader = listening.reader
    // The voice the talk reads with: the short words it says while it waits are made in the same one.
    const mouth = listening.voice

    const soonWords = mouth
      ? createSoonWords({ voice: mouth, busy: () => !!reader?.playing(), rate: settings.speech.rate })
      : undefined

    const lines = createLines(
      (line) => reader?.read(line.key, line.text, line.voice),
      () => reader?.heard(),
    )

    const hush = () => {
      lines.clear()

      if (untrack(() => reader?.playing())?.startsWith(TALK_KEY)) reader?.stop()
    }

    const [call, setCall] = createSignal(createVoiceCallState<ServerCtx>())
    // The one picture the person showed this talk: it stays in memory until another comes or the talk ends.
    const [picture, setPicture] = createSignal<ShownPicture>()
    const [stands, setStands] = createSignal<Beside>()
    const levels = levelStore(platform)
    // Nothing more comes for what the person said last: "stop" asked for silence, not for an answer.
    const [over, setOver] = createSignal(false)
    const view = createMemo(() => voiceCallView(call()))
    // A talk the app carries itself: it reads aloud here, so it may say a word while it thinks, and it hears the other
    // chats of this window. A realtime model brings its own ears and mouth, and nothing of this applies.
    const live = createMemo(() => view().panelOpen && !view().whole)

    createEffect(() => setTalking(view().panelOpen))
    onCleanup(() => setTalking(false))

    /** The voice of the chat's own agent, where it has one. */
    const voiceOf = (ctx: ServerCtx, server: ServerConnection.Key, house: boolean) => {
      const current = untrack(call)
      const id = "viewing" in current ? current.viewing.id : undefined
      const session = id ? ctx.data.session.get(id) : undefined

      if (house || !session || !id) return undefined

      return preferredVoice({
        chat: settings.voice.chat(server, id)?.voice,
        appAgent: session.agent ? settings.voice.agent(session.agent) : undefined,
        fileAgent: ctx.data.location.agent
          .list({ directory: session.location.directory })
          ?.find((item) => item.id === session.agent)?.voice,
      })
    }

    const speak = (ctx: ServerCtx, server: ServerConnection.Key, key: string, text: string, follow?: boolean) => {
      const current = untrack(call)
      const voice = voiceOf(ctx, server, "transport" in current && current.transport?.type === "house")

      lines.say({ key: `${TALK_KEY}${key}`, text, voice }, follow)
    }

    // What the talk says while it waits, and what it says about the other chats; both are pure machines (soon.ts,
    // chats.ts) and these are their drivers.
    let soon: SoonState = INITIAL_SOON_STATE
    let chats: ChatsState = INITIAL_CHATS_STATE
    // The person is speaking now, as the talk's own microphone reports it.
    let person = false
    let said = 0

    const saySoon = (word: SoonWord) => {
      const current = untrack(call)

      if (!live() || view().muted || !("ctx" in current)) return
      const pieces = soonWords?.word(voiceOf(current.ctx, current.server, current.transport?.type === "house"), word)

      // Not made yet: silent rather than late.
      if (!pieces) return
      void reader?.ready(`${SOON_KEY}${word}`, pieces)
    }

    const dispatchSoon = (event: SoonEvent) => {
      const next = transitionSoon(soon, event)

      soon = next.state
      if (event.type === "asked" || event.type === "closed") setOver(false)
      if (event.type === "answered") setOver(true)
      next.effects.forEach((effect) => saySoon(effect.word))
    }

    const line = (words: ChatLine) =>
      words.type === "one"
        ? t(words.kind === "done" ? "openrho.talk.chat.done" : "openrho.talk.chat.waiting", { title: words.title })
        : t.count(words.kind === "done" ? "openrho.talk.chats.done" : "openrho.talk.chats.waiting", words.count)

    const dispatchChats = (event: ChatsEvent) => {
      const next = transitionChats(chats, event)

      chats = next.state
      next.effects.forEach((effect) => {
        const current = untrack(call)

        if (!settings.voice.otherChats() || !("ctx" in current)) return
        speak(current.ctx, current.server, `${NEWS}${++said}`, line(effect.line))
      })
    }

    /** A quiet moment: what waits may be said, then a word about the waiting. */
    const tick = () => {
      // Between two sentences of an answer the reader is silent for a moment: that is not a quiet one.
      if (!live() || person || reader?.playing() || lines.busy()) return

      if (chats.pending.length) return dispatchChats({ type: "quiet" })

      if (view().muted) return
      dispatchSoon({ type: "time", now: Date.now() })
    }

    const prepareSoon = () => {
      const current = untrack(call)

      if (!("ctx" in current) || !("transport" in current) || !saysSoon(current.transport)) return
      soonWords?.prepare(voiceOf(current.ctx, current.server, current.transport?.type === "house"), {
        mmhm: t("openrho.talk.soon.mmhm"),
        second: t("openrho.talk.soon.second"),
        see: t("openrho.talk.soon.see"),
        still: t("openrho.talk.soon.still"),
      })
    }

    // The call's transports and tools, loaded on its first connect and kept across Rejoin.
    let session: ReturnType<typeof createVoiceCall> | undefined
    // The latest transport close; the next join waits for it so the active-call IPC is released in order.
    let closing: Promise<unknown> = Promise.resolve()

    // Resolves once the router shows href; voice must not report a move that didn't happen.
    const routed = (href: string, signal: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        const started = Date.now()

        const check = () => {
          if (signal.aborted) return reject(signal.reason)

          if (location.pathname === href) return resolve()

          if (Date.now() - started > 3000) return reject(new Error("Desktop did not show the session"))
          setTimeout(check, 50)
        }

        check()
      })

    const dispatch = (event: VoiceCallEvent<ServerCtx>) => {
      const current = untrack(call)
      const next = transitionVoiceCall(current, event)

      if (next.state !== current) setCall(next.state)
      next.effects.forEach(perform)
    }

    const perform = (effect: VoiceCallEffect<ServerCtx>) => {
      if (effect.type === "connect") return connect(effect)

      if (effect.type === "teardown") return teardown(effect)

      if (effect.type === "disconnect") {
        unwatch()
        closing = Promise.all([closing, session?.disconnect(effect.attempt)])

        return
      }

      if (effect.type === "activate") return session?.activate(effect.attempt, effect.sync)

      if (effect.type === "instructions") return session?.instructions(effect.attempt, effect.viewing)
      session?.mute(effect.attempt, effect.muted)
    }

    const connect = (effect: Extract<VoiceCallEffect<ServerCtx>, { type: "connect" }>) => {
      const timer = setTimeout(() => dispatch({ type: "connect.timeout", attempt: effect.attempt }), effect.timeout)
      void closing
        .then(() => import("./call"))
        .then(({ createVoiceCall }) => {
          // A call that ended while the module loaded must not leave a session listening behind it.
          if (!isConnecting(untrack(call), effect.attempt)) return
          watch(effect.ctx, effect.server)
          session ??= createVoiceCall({
            ctx: effect.ctx,
            platform,
            open: async (next, signal) => {
              const href = sessionHref(effect.server, next.id)

              // Subagent sessions open inside their root session's tab, which the titlebar finds from the route.
              const tab =
                findSessionTab(tabs.store, effect.server, next.id) ??
                (next.parentID ? undefined : tabs.addSessionTab({ server: effect.server, sessionId: next.id }))

              if (tab) tabs.remember(tab)
              navigate(href)
              await routed(href, signal)
              // A call that ended or dropped mid-open must not take over the view.
              signal.throwIfAborted()
              dispatch({ type: "session.viewed", server: effect.server, session: { id: next.id, title: next.title } })
            },
            transport: effect.transport,
            page: () => location.pathname,
            computer: () => {
              const conn = global.servers.list().find((item) => ServerConnection.key(item) === effect.server)

              return !conn || thisComputer(conn, ServerConnection.http(conn)?.url) ? "this computer" : serverName(conn)
            },
            window: platform.sharedWindows
              ? async (signal) => {
                  const found = await lookAtWindow(
                    platform.sharedWindows!,
                    signal,
                    () => void platform.requestAttention?.().catch(() => undefined),
                  )

                  return found === "refused" || found === "blocked" || found === "unavailable"
                    ? found
                    : { ...found, data: bytesToBase64(found.data) }
                }
              : undefined,
            capture: platform.captureWindow
              ? async (signal) => {
                  const image = await platform.captureWindow?.()

                  if (!image) return undefined

                  signal.throwIfAborted()

                  return { ...image, data: bytesToBase64(image.data) }
                }
              : undefined,
            tabs: () =>
              tabs.store.flatMap((tab) =>
                tab.type === "session" && tab.server === effect.server ? [tab.sessionId] : [],
              ),
            folders: () => settings.call.folders(),
            call: () => untrack(call),
            dispatch,
            speak: (key, text, follow) => speak(effect.ctx, effect.server, key, text, follow),
            soon: dispatchSoon,
            stopSpeaking: hush,
            words: {
              cannotSee: t("openrho.talk.picture.blind"),
              beside: (line, { name, words }) => {
                const text = t(`openrho.talk.beside.${line}`, {
                  name: name || t("openrho.talk.beside.main"),
                  words: words ?? "",
                })

                return `${text.charAt(0).toUpperCase()}${text.slice(1)}`
              },
            },
            beside: setStands,
            lowered: (sessionID, lowered) => void keepLevel(levels, effect.server, sessionID, lowered),
          })

          // A picture added while this module loaded had no one to take it: hand it over now.
          const waiting = untrack(picture)

          if (waiting) session.show(effect.attempt, waiting)

          return session.connect(effect.attempt, effect.viewing, effect.muted)
        })
        .catch(() => dispatch({ type: "connect.failed", attempt: effect.attempt, failure: "connection" }))
        .finally(() => clearTimeout(timer))
    }

    const teardown = (effect: Extract<VoiceCallEffect<ServerCtx>, { type: "teardown" }>) => {
      const done = Promise.all([closing, session?.dispose()])
      const timer = setTimeout(() => dispatch({ type: "end.timeout", attempt: effect.attempt }), effect.timeout)
      session = undefined
      closing = done
      unwatch()
      void done.then(() => {
        clearTimeout(timer)
        dispatch({ type: "end.settled", attempt: effect.attempt })
      })
    }

    // The other chats of this window, while a talk is open: what finished and what waits for the person.
    let watching: (() => void) | undefined

    const unwatch = () => {
      watching?.()
      watching = undefined
    }

    const watch = (ctx: ServerCtx, server: ServerConnection.Key) => {
      unwatch()

      const mine = (sessionID: string) => {
        const current = untrack(call)

        if (!("viewing" in current)) return true

        return current.viewing.id === sessionID || (session?.speaksFor() ?? []).includes(sessionID)
      }

      const news = (kind: ChatNewsKind, id: string, sessionID: string) => {
        // The chats this talk speaks for keep their own words; nothing says them twice.
        if (mine(sessionID)) return dispatchSoon({ type: "closed" })

        if (!settings.voice.otherChats()) return
        const session = ctx.data.session.get(sessionID)

        // A chat of its own, in a tab of this window: nothing else is news here.
        if (!session || session.parentID || !sessionIDHasOpenTab(tabs.store, server, sessionID)) return
        dispatchChats({ type: "news", id, kind, sessionID, title: session.title ?? "" })
      }

      // The person answered, or nobody waits for the answer any more: the waiting line goes with it.
      const withdraw = (sessionID: string) => {
        if (!settings.voice.otherChats()) return
        dispatchChats({ type: "withdraw", sessionID })
      }

      const stops = [
        ctx.sdk.event.on("session.execution.succeeded", (event) => news("done", event.id, event.data.sessionID)),
        ctx.sdk.event.on("permission.asked", (event) => news("waiting", event.id, event.data.sessionID)),
        ctx.sdk.event.on("form.created", (event) => {
          const kind = event.data.form.metadata?.kind

          const asks = ["question", "mcp-elicitation", "websearch.provider", "rhobear-signin"]

          if (!asks.some((item) => item === kind)) return
          news("waiting", event.id, event.data.form.sessionID)
        }),
        ctx.sdk.event.on("permission.replied", (event) => withdraw(event.data.sessionID)),
        ctx.sdk.event.on("form.replied", (event) => withdraw(event.data.sessionID)),
        ctx.sdk.event.on("form.cancelled", (event) => withdraw(event.data.sessionID)),
      ]

      watching = () => stops.forEach((stop) => stop())
    }

    // The talk's own clock: a quiet moment to say what waits, and a word while the model thinks.
    let ticker: ReturnType<typeof setInterval> | undefined

    createEffect(
      on(live, (open) => {
        clearInterval(ticker)
        ticker = undefined
        person = false

        if (!open) {
          dispatchSoon({ type: "closed" })
          dispatchChats({ type: "closed" })

          return
        }

        prepareSoon()
        ticker = setInterval(tick, 250)
      }),
    )

    // A reading that started ends the waiting; one that ended leaves a quiet moment to make the words ahead.
    createEffect(
      on(
        () => reader?.playing(),
        (playing) => {
          if (!live()) return

          if (!playing) return prepareSoon()

          if (playing.startsWith(TALK_KEY) && !playing.startsWith(SOON_KEY)) dispatchSoon({ type: "sounding" })
        },
      ),
    )

    onCleanup(() => {
      clearInterval(ticker)
      unwatch()
    })

    const end = () => {
      setPicture(undefined)
      dispatch({ type: "end" })
    }

    window.addEventListener("pagehide", end)
    window.addEventListener("beforeunload", end)
    onCleanup(() => {
      window.removeEventListener("pagehide", end)
      window.removeEventListener("beforeunload", end)
      setPicture(undefined)
      dispatch({ type: "disposed" })
    })


    const [started, setStarted] = createSignal<CallStart>()

    /** What a restart would start now, while that is not what the running call started with. */
    function changed(house: VoiceTransportChoice | undefined) {
      const now = call()

      if (now.status === "idle" || now.status === "ending") return

      return nextLine({
        started: started(),
        house,
        whole: settings.speech.whole()?.model,
        working: now.ctx.data.session.status(now.viewing.id) === "running",
      })
    }

    // A restart waits until the old call has let go of the microphone.
    const [again, setAgain] = createSignal<() => void>()

    createEffect(() => {
      const next = again()

      if (!next || call().status !== "idle") return
      setAgain(undefined)
      untrack(next)
    })

    /** Hangs up and calls again in the same chat: the talk is kept there. */
    function restart(line: VoiceTransportChoice) {
      const now = untrack(call)

      if (now.status === "idle" || now.status === "ending") return
      const { server, ctx, viewing } = now
      // Whoever muted it keeps a closed microphone in the new one.
      const muted = "muted" in now && now.muted
      // The card still has to come back with the app, though the talk is drawn anew; over Settings it stays small.
      const left = away()
      const shown = size()
      setAgain(() => () => {
        start(server, ctx, viewing, line, muted)
        setAway(left)
        setSize(shown)
      })
      end()
    }

    function start(
      server: ServerConnection.Key,
      ctx: ServerCtx,
      session: Pick<SessionInfo, "id" | "title">,
      transport?: Extract<Parameters<typeof dispatch>[0], { type: "start" }>["transport"],
      muted?: boolean,
    ) {
      const event: VoiceCallEvent<ServerCtx> = {
        type: "start",
        server,
        ctx,
        session: { id: session.id, title: session.title },
      }

      if (transport) event.transport = transport

      if (muted) event.muted = true

      setPicture(undefined)

      // Beside a chat that works the card stands open: it says which chat, and has the two presses.
      if (untrack(call).status === "idle") {
        setStarted(startedWith(transport, settings.speech.whole()?.model))
        setAway(false)
        setSize(ctx.data.session.status(session.id) === "running" ? "card" : "float")
      }

      // What was being read aloud waits where it is, before the talk takes the voice.
      reader?.hold()

      dispatch(event)
    }

    return {
      view,
      end,
      mute: () => dispatch({ type: "mute.toggled" }),
      rejoin: () => dispatch({ type: "rejoin" }),
      say(text: string) {
        const current = untrack(call)
        hush()

        if (current.status === "connected") session?.say(current.attempt, text)
      },
      /** Reads the picture the person gave; says why it cannot be used, or shows it and keeps it for the talk. */
      async showPicture(file: File): Promise<PictureTrouble | undefined> {
        const read = await readPicture(file)

        if (read.type === "trouble") return read.trouble
        setPicture(read.picture)
        const current = untrack(call)

        if (current.status !== "idle" && current.status !== "ending") session?.show(current.attempt, read.picture)

        return undefined
      },
      removePicture() {
        setPicture(undefined)
        const current = untrack(call)

        if (current.status !== "idle" && current.status !== "ending") session?.removePicture()
      },
      /** The chat the talk stands beside, while that chat works. */
      beside(): (Beside & { readonly title: string }) | undefined {
        const current = call()
        const found = stands()

        if (!found || !("ctx" in current) || current.ctx.data.session.status(found.mainID) !== "running") return

        return {
          ...found,
          title: current.ctx.data.session.get(found.mainID)?.title || t("openrho.talk.beside.main"),
        }
      },
      stopMain() {
        const current = untrack(call)

        if (current.status === "connected") session?.stopMain(current.attempt)
      },
      passOn() {
        const current = untrack(call)

        if (current.status === "connected") session?.passOn(current.attempt)
      },
      /** Shows the side chat. The talk stays with the chat it stands beside. */
      openSide() {
        const current = untrack(call)
        const id = untrack(stands)?.sideID

        if (!id || !("server" in current)) return
        tabs.remember(tabs.addSessionTab({ server: current.server, sessionId: id }))
        navigate(sessionHref(current.server, id))
      },
      /** The picture the talk is about, for the small preview in its card. */
      picture: () => picture(),
      /** The person began to speak: it stops, and nothing more of that answer is read. */
      cut() {
        const current = untrack(call)
        hush()

        if (current.status === "connected") session?.cut(current.attempt)
      },
      /** Nobody owes the person an answer now. */
      over,
      /** Tells the call who is heard now, so an answer waits for the person to finish. */
      sounds(user: boolean, assistant: boolean) {
        const current = untrack(call)

        if (current.status !== "connected") return
        person = user

        if (user) {
          dispatchSoon({ type: "person.spoke", now: Date.now() })

          // A word it is saying gives way at once to the person, like any reading.
          if (reader?.playing()?.startsWith(SOON_KEY)) reader.stop()
        }

        session?.sounds(current.attempt, user, assistant)
      },
      /** Tells the call which session is on screen; ignored unless a call on that server is open. */
      syncSession(server: ServerConnection.Key, session: SessionInfo) {
        dispatch({ type: "session.viewed", server, session: { id: session.id, title: session.title } })
      },
      start,
      changed,
      restart,
    }
  },
})
