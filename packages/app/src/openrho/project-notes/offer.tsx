import type { SessionMessageInfo } from "@openrho/client/promise"
import { useMarkdown } from "@openrho/session-ui/context/markdown"
import { createEffect, createMemo, createResource, createSignal, onCleanup, Show } from "solid-js"
import { reconcile } from "solid-js/store"
import { useLanguage } from "@/runtime/i18n/language"
import { useData } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"
import { showToast } from "@/shell/notifications/toast"
import { Button, Menu } from "../kit"
import { arrived } from "../arrived"
import { madeFiles } from "../made-files"
import { usePulls } from "../pulls"
import { usePushed } from "../pushed"
import { useT } from "../use-t"
import { projectNotes } from "./store"
import { pressSend, type NotesSend } from "./send-machine"
import {
  isInstruction,
  neverForProject,
  notNow,
  notesAsk,
  notesFolders,
  notesFree,
  notesOffer,
  type NotesQuiet,
} from "./when"
import "../openrho.css"

/**
 * Under the last answer: the chat has learned this project, and offers to write it down once, in AGENTS.md, so every
 * new chat starts with it. It asks the folder at the first free moment and lists it again when a run ends, never while
 * the chat works, and shows only when nothing else under the answer comes first: a pull request card, an error or a
 * question.
 */
export function ProjectNotesOffer(props: {
  sessionID: string
  directory: string | undefined
  project: string | undefined
  helper: boolean
  working: boolean
}) {
  const t = useT()
  const language = useLanguage()
  const data = useData()
  const server = useServerSDK()
  const pulls = usePulls()
  const pushed = usePushed(() => props.sessionID)
  const [notes, setNotes, , notesReady] = projectNotes(server.scope)
  const [send, setSend] = createSignal<NotesSend>({ type: "ready" })

  const messages = createMemo(() => data.session.message.list(props.sessionID))
  const quiet = (): NotesQuiet => ({ chats: notes.chats, projects: notes.projects })

  // The folder is asked about at the first moment the chat is free; the listing below is refreshed when it moves on.
  const [folder, setFolder] = createSignal<string>()
  createEffect(() => {
    const directory = notesAsk({
      helper: props.helper,
      working: props.working,
      project: props.project,
      directory: props.directory,
      asked: folder(),
    })

    if (directory) setFolder(directory)
  })

  // The transcript at the last moment the chat was not working: notes can appear after the first listing, written by
  // a shell, another chat or an editor, so the folder is listed again when a run ends or the chat moves on.
  const settled = createMemo((previous: number) => (props.working ? previous : messages().length), 0)

  const [found] = createResource(
    () => {
      const directory = folder()

      if (!directory) return

      return { directory, at: settled() }
    },
    async ({ directory }) => {
      const [instructions, location] = await Promise.all([
        server.api.experimental.location.instructions({ location: { directory } }).catch(() => undefined),
        server.api.location.get({ location: { directory } }).catch(() => undefined),
      ])

      // The engine reads instruction files in every folder up to the project's own, where the command writes them. A
      // folder that cannot be listed leaves the answer unknown, so nothing is offered. Every folder is listed through
      // the chat's own Location: the API walks parents and siblings, so the project boots once, not once per folder.
      const folders = notesFolders(directory, location?.project.directory)

      const listed = await Promise.all(
        folders.map((folder) => server.api.file.list({ location: { directory }, path: folder })),
      )

      const entries = listed.flatMap((list) => list.data)

      return {
        folders,
        missing: !entries.some((entry) => entry.type === "file" && isInstruction(entry.path)),
        readable: instructions?.readable ?? false,
      }
    },
  )

  // A form or an approval waits for the person's answer; the last answer failed or the run it belongs to did.
  const question = createMemo(
    () =>
      (data.session.form.list(props.sessionID)?.length ?? 0) > 0 ||
      (data.session.permission.list(props.sessionID)?.length ?? 0) > 0,
  )

  // The pull request card ChatPulls draws for this chat: a branch it pushed, or a pull request it opened.
  const pulled = createMemo(
    () =>
      pushed.items().length > 0 ||
      (pulls.found()?.items.some((item) => item.openedBy?.sessionID === props.sessionID) ?? false),
  )

  // The made-file card draws only the files that are really there, so the offer waits for the same answer. The
  // transcript is read only where the offer could show, never while the chat works.
  const links = useMarkdown()
  const [made, setMade] = createSignal(false)
  createEffect(() => {
    if (!props.project || props.helper || props.working) return

    const paths = madeFiles(messages())

    if (paths.length === 0) return setMade(false)

    let gone = false
    onCleanup(() => (gone = true))
    void Promise.all(paths.map(async (path) => ((await links?.localFileExists?.(path)) ? path : undefined))).then(
      (there) => !gone && setMade(there.some((path) => path !== undefined)),
    )
  })

  const free = createMemo(() => {
    if (props.working) return false

    return notesFree({
      question: question(),
      pull: pulled(),
      made: made(),
      known: pushed.access() !== undefined,
      failed: failed(messages()),
    })
  })

  const offer = createMemo(() => {
    if (!notesReady() || !props.project || props.helper || props.working) return false

    return notesOffer(
      {
        project: props.project,
        helper: props.helper,
        working: props.working,
        free: free(),
        readable: arrived(found)?.readable ?? false,
        missing: arrived(found)?.missing,
        folders: arrived(found)?.folders,
        scriptDiffs: data.location.flag("full_codemode"),
        scriptSteps: data.location.flag("full_codemode"),
        sessionID: props.sessionID,
        quiet: quiet(),
      },
      messages,
    )
  })

  const remember = (next: NotesQuiet) => {
    setNotes("chats", [...next.chats])
    setNotes("projects", reconcile({ ...next.projects }))
  }

  const dismiss = () => {
    if (!props.project) return
    remember(notNow(quiet(), props.sessionID, props.project))
  }

  const never = () => {
    if (!props.project) return
    remember(neverForProject(quiet(), props.project))
  }

  const write = () => {
    const step = pressSend(send())

    if (!step.go) return
    setSend(step.send)

    void data.session
      .sequence(props.sessionID, () =>
        server.api.session.command({ sessionID: props.sessionID, name: "init", text: "" }),
      )
      .then(
        () => setSend({ type: "sent" }),
        (error) => {
          setSend({ type: "ready" })
          showToast({
            variant: "error",
            title: t("openrho.notes.failed"),
            description: formatServerError(error, language.t),
          })
        },
      )
  }

  return (
    <Show when={offer() && send().type !== "sent"}>
      <div class="rb-app rb-card rb-pad openrho-refused openrho-notes" data-component="openrho-notes" role="status">
        <span class="rb-grow">
          <span>{t("openrho.notes.offer")}</span>
          <small>{t("openrho.notes.detail")}</small>
        </span>
        <span class="rb-row">
          <Button small kind="primary" busy={send().type === "sending"} onClick={write}>
            {t(send().type === "sending" ? "openrho.notes.writing" : "openrho.notes.write")}
          </Button>
          <Button small onClick={dismiss}>
            {t("openrho.notes.notNow")}
          </Button>
          <Menu label={t("openrho.more")} items={[{ label: t("openrho.notes.never"), run: never }]} />
        </span>
      </div>
    </Show>
  )
}

/** The last answer failed, is waiting to retry, or the run it belongs to did. */
function failed(messages: readonly SessionMessageInfo[]) {
  const answer = messages.findLast((message) => message.type === "assistant")

  if (answer?.error || answer?.retry || answer?.finish === "error") return true

  return messages.findLast((message) => message.type === "idle")?.outcome === "failed"
}
