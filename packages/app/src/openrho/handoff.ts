export const HANDOFF_COMMAND = "session.openrho.handoff"

export const HANDOFF_LABEL = "Finish this in OpenRho"

export type HandoffJob = { folder: string; branch: string; commit: string; summary: string }

export type HandoffModel = { providerID: string; id: string; name: string; enabled: boolean; type?: string }

/** Any chat model can finish the job, whoever it comes from, but not the Claude Code program being handed over from. */
export function handoffModels<T extends HandoffModel>(models: readonly T[]) {
  return models.filter(
    (model) => model.enabled && model.providerID !== "claude-agent" && (!model.type || model.type === "chat"),
  )
}

/** Two providers may offer one model id. */
export const handoffKey = (model: HandoffModel) => `${model.providerID}/${model.id}`

export function canStartHandoff(job: HandoffJob, model: string | undefined, busy: boolean) {
  return !!(job.folder.trim() && job.summary.trim() && model && !busy)
}

/** Port of Builds' handoverPrompt: only the person's approved draft, no terminal input or automatic checkout. */
export function handoffPrompt(job: HandoffJob) {
  return [
    "Take over my stopped coding job in OpenRho.",
    "Folder: " + job.folder,
    "Branch: " + (job.branch.trim() || "Not supplied"),
    "Last commit: " + (job.commit.trim() || "Not supplied"),
    "",
    "What you take over, which I approved:",
    "",
    job.summary.trim(),
    "",
    "Start from the repository and Git as they are now: read the repository and Git first.",
    "Verify the branch and last commit against the working tree; preserve existing changes and do not reset or switch branches automatically.",
    "Leave the original session alone; I may go back to it.",
  ].join("\n")
}

export type HandoffResult =
  | { kind: "started" }
  | { kind: "busy" }
  | { kind: "preflight"; models?: readonly HandoffModel[] }
  | { kind: "uncertain" }

type HandoffAPI<S, P, M> = {
  list: () => Promise<readonly M[]>
  create: (id: S, job: HandoffJob, model: M) => Promise<S>
  prompt: (sessionID: S, id: P, text: string) => Promise<unknown>
}

type HandoffTabs<S, T> = {
  add: (id: S) => T
  remember: (tab: T, id: S) => void
  close: () => void
  select: (tab: T) => void
}

type Pending<S, P, M> = {
  sessionID: S
  promptID: P
  job: HandoffJob
  model: M
  created?: S
  admitted: boolean
}

/** One flow per server/workspace, not per dialog. An uncertain write keeps its identity and approved input. */
export function createHandoffController<S extends string, P extends string, M extends HandoffModel>(
  ids: () => { sessionID: S; promptID: P },
) {
  let pending: Pending<S, P, M> | undefined
  let busy = false
  let opened = false

  return {
    pending: () => pending,
    open() {
      if (busy || opened) return false
      opened = true

      return true
    },
    // Dismissal never cancels an approved request or loses its retry identity.
    dismiss() {
      opened = false
    },
    async start<T>(
      job: HandoffJob,
      selected: HandoffModel,
      getApi: () => HandoffAPI<S, P, M>,
      tabs: HandoffTabs<S, T>,
    ): Promise<HandoffResult> {
      if (busy) return { kind: "busy" }
      busy = true

      try {
        if (!pending) {
          if (!canStartHandoff(job, selected.id, false)) return { kind: "preflight" }
          let models: readonly M[]

          try {
            models = handoffModels(await getApi().list())
          } catch {
            return { kind: "preflight" }
          }

          const model = models.find((item) => item.id === selected.id && item.providerID === selected.providerID)

          if (!model) return { kind: "preflight", models }
          // Freeze only after preflight, immediately before the first possibly accepted write.
          pending = { ...ids(), job: { ...job }, model: { ...model }, admitted: false }
        }

        const attempt = pending

        if (!attempt.created) {
          attempt.created = await getApi().create(attempt.sessionID, attempt.job, attempt.model)
        }

        if (!attempt.admitted) {
          await getApi().prompt(attempt.created, attempt.promptID, handoffPrompt(attempt.job))
          attempt.admitted = true
        }

        const tab = tabs.add(attempt.created)
        tabs.remember(tab, attempt.created)
        tabs.close()
        tabs.select(tab)
        pending = undefined

        return { kind: "started" }
      } catch {
        return pending ? { kind: "uncertain" } : { kind: "preflight" }
      } finally {
        busy = false
      }
    },
  }
}
