import { createResource, Show } from "solid-js"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { useDialog } from "@opencode/ui/context/dialog"
import { SessionID } from "@opencode/schema/session-id"
import { SessionMessage } from "@opencode/schema/session-message"
import { useCommand } from "@/shell/commands/command"
import { useServer } from "@/runtime/server/current"
import { useTabs } from "@/shell/tabs/tabs"
import type { SessionModel } from "@/session/model"
import { HANDOFF_COMMAND, HANDOFF_LABEL, handoffModels, createHandoffController, type HandoffJob, type HandoffModel } from "./handoff"
import { HandoffScreen } from "./handoff-screen"

type API = ReturnType<typeof useServer>["ctx"]["sdk"]["api"]
type CatalogModel = Awaited<ReturnType<API["model"]["list"]>>["data"][number]
const newFlow = () => createHandoffController<SessionID, SessionMessage.ID, CatalogModel>(() => ({
  sessionID: SessionID.create(),
  promptID: SessionMessage.ID.create(),
}))
// Survives dialog dismissal and session screen remounts within this app instance.
const flows = new Map<string, ReturnType<typeof newFlow>>()

export function useHandoffCommand(session: SessionModel) {
  const command = useCommand()
  const server = useServer()
  const tabs = useTabs()
  const dialog = useDialog()

  const open = () => {
    const source = session.data.info()
    if (!source) return
    const directory = source.location.directory
    const location = { directory }
    const key = JSON.stringify([server.key, directory])
    const flow = flows.get(key) ?? newFlow()
    flows.set(key, flow)
    if (!flow.open()) return
    const summary = session.history.lastUserMessage()?.text.trim().slice(0, 2000) ?? ""
    const dialogID = "openrho-handoff-" + SessionMessage.ID.create()
    const load = async () => {
      const pending = flow.pending()
      if (pending) return { job: pending.job, models: [pending.model], locked: true, loadError: undefined }
      const [vcs, catalog] = await Promise.allSettled([
        server.ctx.sdk.api.vcs.get({ location }),
        server.ctx.sdk.api.model.list({ location }),
      ])
      return {
        job: {
          folder: directory,
          branch: vcs.status === "fulfilled" ? vcs.value.data.branch.current ?? "" : "",
          commit: "",
          summary: summary ? "Original request (edit to describe what remains):\n" + summary : "",
        },
        models: catalog.status === "fulfilled" ? handoffModels(catalog.value.data) : [],
        locked: false,
        loadError: catalog.status === "rejected" ? "Could not load models. Close this screen and try again." : undefined,
      }
    }
    // The controller asks for a fresh adapter for every request, including retries after reconnect.
    const getApi = () => {
      const api = server.ctx.sdk.api
      return {
        list: async () => (await api.model.list({ location })).data,
        create: async (id: SessionID, job: HandoffJob, model: CatalogModel) => SessionID.make((await api.session.create({
          id,
          title: "OpenRho hand-off",
          location: { directory: job.folder },
          model: { providerID: model.providerID, id: model.id },
        })).id),
        prompt: (sessionID: SessionID, id: SessionMessage.ID, text: string) => api.session.prompt({ sessionID, id, text }),
      }
    }
    const start = (job: HandoffJob, selected: HandoffModel) => flow.start(job, selected, getApi, {
      add: (id) => tabs.addSessionTab({ server: server.key, sessionId: id }),
      remember: (tab, id) => tabs.rememberSessionRoute(tab, id),
      close: () => dialog.close(dialogID),
      select: (tab) => tabs.select(tab),
    })
    void dialog.show(() => {
      const [data] = createResource(load)
      return (
        <Dialog fit size="tall" preventBackdropDismiss>
          <DialogHeader><DialogTitleGroup title={HANDOFF_LABEL} /></DialogHeader>
          <DialogBody>
            <Show when={data()} fallback={<p role="status">Reading the branch and model catalog…</p>} keyed>
              {(value) => <HandoffScreen job={value.job} models={value.models} locked={value.locked} loadError={value.loadError} onStart={start} onCancel={() => dialog.close(dialogID)} />}
            </Show>
          </DialogBody>
        </Dialog>
      )
    }, () => flow.dismiss(), dialogID)
  }

  // The command is intentionally manual: OpenRho does not observe external terminal usage limits.
  command.register("openrho-handoff", () => [{
    id: HANDOFF_COMMAND,
    title: HANDOFF_LABEL,
    description: "Continue a Claude Code or Codex job using OpenRho",
    category: "Session",
    section: "session",
    keywords: "handoff Claude Code Codex usage limit",
    disabled: !session.data.info(),
    onSelect: open,
  }])
}
