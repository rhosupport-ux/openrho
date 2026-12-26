import type { Accessor } from "solid-js"
import type { SessionUserActions } from "@openrho/session-ui/actions"

type PendingActions = NonNullable<SessionUserActions["pending"]>

/** The timeline's own session, which a kept timeline holds while another session is routed. */
export type TimelineActionsView = {
  sessionID: Accessor<string | undefined>
  isChild: Accessor<boolean>
}

/** Pending input actions, for any session. */
export type TimelinePendingActions = Omit<PendingActions, "status"> & {
  status: (sessionID: string, messageID: string) => ReturnType<PendingActions["status"]>
}

/** A timeline's message actions. A child session's timeline only opens attachments. */
export function createTimelineActions(
  view: TimelineActionsView,
  actions: Required<Pick<SessionUserActions, "revert" | "fork" | "chooseModel" | "openAttachment">> & {
    pending: TimelinePendingActions
    interrupt: (sessionID: string) => Promise<void> | void
    retry: (sessionID: string) => Promise<void> | void
    goOnWith: (sessionID: string, model: { providerID: string; modelID: string }) => Promise<void> | void
  },
): SessionUserActions {
  const pending: PendingActions = {
    status: (messageID) => {
      const id = view.sessionID()

      return id ? actions.pending.status(id, messageID) : undefined
    },
    queue: actions.pending.queue,
    remove: actions.pending.remove,
  }

  return {
    get revert() {
      return view.isChild() ? undefined : actions.revert
    },
    get fork() {
      return view.isChild() ? undefined : actions.fork
    },
    get pending() {
      return view.isChild() ? undefined : pending
    },
    get chooseModel() {
      return view.isChild() ? undefined : actions.chooseModel
    },
    get interrupt() {
      if (view.isChild()) return undefined
      const id = view.sessionID()

      return id ? () => actions.interrupt(id) : undefined
    },
    get retry() {
      if (view.isChild()) return undefined
      const id = view.sessionID()

      return id ? () => actions.retry(id) : undefined
    },
    get goOnWith() {
      if (view.isChild()) return undefined
      const id = view.sessionID()

      return id ? (model: { providerID: string; modelID: string }) => actions.goOnWith(id, model) : undefined
    },
    openAttachment: actions.openAttachment,
  }
}
