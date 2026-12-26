import { createResource } from "solid-js"
import { getFilename } from "@openrho/util/path"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useSettings } from "@/settings/model"
import { preferredVoice, voiceID } from "@/voice-read/choice"
import { ServerConnection } from "@/runtime/server/registry"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { useAgentName } from "./agent-name"
import { sideOf } from "./chat-side-model"
import { useMachineName } from "./frame"
import { thisComputer } from "./model"

/**
 * Who a chat is with, the folder it works in, and the machine: always (`machine`), or only when it is another one.
 * Without `place` neither folder nor machine is said, for a line that stands beside them.
 */
export function useAboutChat() {
  const language = useLanguage()
  const agent = useAgentName()
  const machine = useMachineName()
  const settings = useSettings()
  const platform = usePlatform()
  const voice = platform.platform === "desktop" ? platform.voice : undefined
  const [resource] = createResource(async () => (await voice?.state())?.state)

  /** A copy of a project (a worktree) has a made-up name: the project's own says where the chat works. */
  const folder = (entry: InboxEntry, session: InboxEntry["session"]) => {
    const directory = session.location.directory

    const project = /[/\\]worktree[/\\]/.test(directory)
      ? entry.ctx.projects.list().find((item) => item.id === session.projectID)
      : undefined

    return project
      ? language.t("openrho.where.copyOf", { name: getFilename(project.worktree) })
      : getFilename(directory)
  }

  return (entry: InboxEntry, session = entry.session, always = false, place = true) => {
    const here = thisComputer(entry.conn, ServerConnection.http(entry.conn)?.url)
    const loaded = resource.state === "ready" || resource.state === "refreshing"
    const catalog = loaded ? resource.latest : undefined
    const agentID = session.agent ?? "build"

    const file = entry.ctx.data?.location.agent
      .list({ directory: session.location.directory })
      ?.find((item) => item.id === agentID)?.voice

    const choice = preferredVoice({
      chat: settings.voice.chat(entry.server, session.id)?.voice,
      appAgent: settings.voice.agent(agentID),
      fileAgent: file,
    })

    const name =
      choice && voiceID(choice) !== catalog?.voice
        ? (catalog?.voices.find((item) => item.id === voiceID(choice))?.label ?? voiceID(choice))
        : undefined

    // A Chat chat is one thing for a person: no agent and no folder, and only another computer when it is one.
    if (sideOf(session.agent) === "chat")
      return [name && language.t("openrho.voice.of", { name }), here ? "" : machine(entry.conn)]
        .filter(Boolean)
        .join(", ")

    return [
      agent(session.agent),
      name && language.t("openrho.voice.of", { name }),
      place && folder(entry, session),
      place && (here ? (always ? language.t("openrho.machine.here") : "") : machine(entry.conn)),
    ]
      .filter(Boolean)
      .join(", ")
  }
}

/** The name a model list gives a model, else its id: the row still says which model before the list answers. */
export function chatModelName(
  list: readonly { readonly id: string; readonly providerID: string; readonly name: string }[] | undefined,
  ref: { readonly id: string; readonly providerID: string } | undefined,
) {
  if (!ref) return undefined

  return list?.find((item) => item.id === ref.id && item.providerID === ref.providerID)?.name ?? ref.id
}

/**
 * The model a chat answers with, named by a model list that is here already: its folder's, else its computer's. Never
 * asked for: that would wake up the folder of every chat in the list.
 */
export function useChatModel() {
  return (entry: InboxEntry, session = entry.session) => {
    const data = entry.ctx.data
    const list = data?.location.model.list({ directory: session.location.directory }) ?? data?.location.model.list()

    return chatModelName(list, session.model)
  }
}

/** The computer a chat runs on, named only when it is not this one. */
export function useChatComputer() {
  const machine = useMachineName()

  return (entry: InboxEntry) =>
    thisComputer(entry.conn, ServerConnection.http(entry.conn)?.url) ? undefined : machine(entry.conn)
}
