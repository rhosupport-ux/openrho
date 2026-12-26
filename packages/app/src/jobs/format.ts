import type { JobInfo } from "@openrho/client/promise"
import type { useLanguage } from "@/runtime/i18n/language"

type Translate = ReturnType<typeof useLanguage>["t"]

type WaitingData = {
  session: {
    permission: {
      list: (sessionID: string) => unknown[] | undefined
    }
    form: {
      list: (sessionID: string) => { metadata?: { kind?: string } }[] | undefined
    }
  }
}

/** The job's own session, not its parent's, holds a request that is waiting for the person. */
export function jobWaitsForYou(row: JobInfo, data: WaitingData) {
  const sessionID = row.kind === "subagent" ? row.childSessionID : row.sessionID
  const permission = data.session.permission.list(sessionID)?.length

  const form = data.session.form
    .list(sessionID)
    ?.some(
      (item) =>
        item.metadata?.kind === "question" ||
        item.metadata?.kind === "websearch.provider" ||
        item.metadata?.kind === "rhobear-signin" ||
        item.metadata?.kind === "mcp-elicitation",
    )

  return Boolean(permission || form)
}

/** The name the person gave this job, or the first name its kind and command give it. */
export function jobTitle(row: JobInfo, t: Translate, name?: string) {
  const own = name?.trim()

  if (own) return own
  const title = row.title?.trim()

  // The engine's own name for a script without one says nothing to a person.
  const named = title !== "Code Mode script" && (row.kind !== "shell" || title !== row.command)

  if (title && named) return title

  switch (row.kind) {
    case "shell":
      return t("openrho.jobs.command")
    case "subagent":
      return row.description
    case "codemode":
      return t("openrho.jobs.codemode")
    case "image":
      return title || t("openrho.jobs.image")
    case "video":
      return title || t("openrho.jobs.video")
  }
}
