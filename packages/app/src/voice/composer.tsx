import { createEffect, onMount, type ParentProps } from "solid-js"
import { useNavigate } from "@solidjs/router"
import type { SessionInfo } from "@openrho/client/promise"
import { Model } from "@openrho/schema/model"
import type { ComposerModel } from "@/composer/model"
import { ON_THIS_COMPUTER } from "@/openrho/local-providers"
import { useModels } from "@/providers/models/models"
import { useLocal } from "@/providers/models/selection"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { useServer } from "@/runtime/server/current"
import { useSessionLayout } from "@/session/session-layout"
import { useSettingsDialog } from "@/settings/command"
import { useSettings } from "@/settings/model"
import { useCommand } from "@/shell/commands/command"
import { showToast } from "@/shell/notifications/toast"
import { sessionHref } from "@/shell/routes/session"
import { useTabs } from "@/shell/tabs/tabs"
import { useWorkspaceLocation } from "@/workspaces/location"
import { useVoice } from "./context"
import { houseLine } from "./restart"
import { canPlace, canTalk, dialled, rang, taken } from "./dial"
import { giveAllBack, levelStore } from "./kept-levels"
import { setFirst, setSize, talking } from "./live"

/** A live talk goes along to the chat on screen. */
export function VoiceComposer(props: ParentProps<{ session: SessionInfo | undefined }>) {
  const voice = useVoice()
  const server = useServer()
  const platform = usePlatform()

  // A window that closed in the middle of a talk left a chat thinking less than its person wants.
  onMount(() => {
    if (!talking()) void giveAllBack(levelStore(platform), server.ctx, server.key)
  })

  createEffect(() => {
    const session = props.session

    if (session) voice.syncSession(server.key, session)
  })

  return props.children
}

/** The wave of the question box: a live talk with this chat, or with the new one it starts. */
export function useTalk(model: Pick<ComposerModel, "mode">) {
  const platform = usePlatform()

  // Before anything a chat needs: a box also stands where there is no chat and nobody to talk to.
  if (!canTalk(platform)) return () => undefined

  const voice = useVoice()
  const server = useServer()
  const settings = useSettings()
  const language = useLanguage()
  const command = useCommand()
  const layout = useSessionLayout()
  const workspace = useWorkspaceLocation()
  const local = useLocal()
  const models = useModels()
  const tabs = useTabs()
  const navigate = useNavigate()
  const openSettings = useSettingsDialog("voice")

  const here = () => {
    const id = layout.params.id

    return id ? server.ctx.data.session.get(id) : undefined
  }

  /** A new page's talk starts its chat, with the agent and the model that stand in the box. */
  const fresh = async () => {
    const chosen = local.model.current()

    if (!chosen) return
    const variant = local.model.variant.current()

    const created = server.ctx.data.session.create({
      agent: local.agent.current()?.name,
      model: Model.Ref.parse(`${chosen.provider.id}/${chosen.id}${variant ? `#${variant}` : ""}`),
      location: { directory: workspace().directory },
    })

    const session = await created.request
    tabs.remember(tabs.addSessionTab({ server: server.key, sessionId: created.id }))
    navigate(sessionHref(server.key, created.id))

    return session
  }

  const explained = (begin: () => void) => {
    if (voice.view().panelOpen) return void setSize("card")

    if (settings.speech.explained()) return begin()
    setFirst({ begin, settings: openSettings })
  }

  const talk = () =>
    explained(() => {
      const session = here()
      const working = !!session && server.ctx.data.session.status(session.id) === "running"
      // A voice that thinks by itself knows nothing of the work: beside a chat that works, the chat's own model answers.
      // Nor of what a chat that rang has to say: it is read from the chat, also when its run is already over.
      const whole = working || (session && rang(session.id)) ? undefined : settings.speech.whole()
      const line = whole ? { type: "realtime" as const, model: whole.model } : { type: "session" as const }

      if (session) return voice.start(server.key, server.ctx, session, line)
      void fresh().then(
        (made) => made && voice.start(server.key, server.ctx, made, line),
        (error) => showToast({ title: formatServerError(error, language.t) }),
      )
    })

  const call = (): void => {
    const line = houseLine(models.list(), {
      chosen: settings.call.brain(),
      local: (id) => ON_THIS_COMPUTER.has(id),
    })

    if (!line) return void showToast({ title: language.t("openrho.talk.noBrain") })

    // From a page with no chat yet the call starts its chat, as a talk does.
    explained(() => {
      const session = here()

      if (session) return voice.start(server.key, server.ctx, session, line)
      void fresh().then(
        (made) => made && voice.start(server.key, server.ctx, made, line),
        (error) => showToast({ title: formatServerError(error, language.t) }),
      )
    })
  }

  // The side bar's phone button, and a ringing card's Answer: that one waits for the caller's own chat.
  createEffect(() => {
    const want = dialled()
    if (!want) return
    const session = here()?.id
    if (want.session) {
      if (want.session === session && taken(session)) talk()
      return
    }
    if (canPlace({ models: models.list().length, chat: session, model: local.model.current() }) && taken()) call()
  })

  command.register("talk", () => [
    {
      // The same talk the wave starts, also while the chat works: for the keyboard and the list.
      id: "voice.talk",
      title: language.t("openrho.talk"),
      description: language.t("openrho.talk.here.text"),
      category: language.t("command.category.session"),
      keybind: "mod+alt+v",
      onSelect: talk,
    },
    {
      id: "voice.call",
      title: language.t("openrho.talk.call"),
      description: language.t("openrho.talk.call.text"),
      category: language.t("command.category.session"),
      onSelect: call,
    },
  ])

  return () => {
    if (model.mode() === "shell") return

    if (!here() && !local.model.current()) return

    return talk
  }
}
