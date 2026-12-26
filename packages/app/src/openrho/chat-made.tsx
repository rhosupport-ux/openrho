import { useMarkdown } from "@openrho/session-ui/context/markdown"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { Portal } from "solid-js/web"
import { FileAction } from "@openrho/plugin/gui/file"
import { artifactKind } from "@openrho/util/artifact"
import { usePlatform } from "@/runtime/platform/platform"
import { usePluginHost } from "@/runtime/plugin/host"
import { useData, useServer } from "@/runtime/server/current"
import { showToast } from "@/shell/notifications/toast"
import { Button, Glyph, Sheet } from "./kit"
import { inFolder, normalizePath } from "./made"
import { fileKind, fileName, madeFiles } from "./made-files"
import { SignedOut, useCopy, useRhobear } from "./shared"
import { shareProblemKey, SHARING, type ShareProblem, type ShareReason } from "./share-words"
import { useT } from "./use-t"

// The same reasons core returns from panels.sharePage, and the same page shape the protocol carries.
type SharedPage = {
  id: string
  url: string
  title: string
  sizeBytes: number
  createdAt: string
  updatedAt: string
  takenDown?: boolean
  path?: string
  changed?: boolean
}

type ShareAnswer = { page: SharedPage | null; reason?: ShareReason; missing?: readonly string[] }

/** Under the last answer: the documents it made, each one press from standing beside the chat. */
export function ChatMade(props: { sessionID: string; directory: string | undefined; working: boolean }) {
  const data = useData()
  const host = usePluginHost()

  const files = createMemo(() => (props.working ? [] : madeFiles(data.session.message.list(props.sessionID))), [], {
    equals: (a, b) => a.join("\n") === b.join("\n"),
  })

  // What a plugin does with a file of this kind, such as opening a 3D file in its editor.
  const actions = (path: string): MadeAction[] =>
    host
      .items(FileAction)
      .filter((item) => item.value.kinds.includes(artifactKind(path)))
      .map((item) => ({
        title: item.value.title,
        run: () => {
          const session = host.context(item.plugin)?.sessions.current()

          if (!session || session.id !== props.sessionID) return
          void Promise.try(() => item.value.run({ path, session })).catch((cause: unknown) =>
            console.error(`[plugin] ${item.plugin}`, cause),
          )
        },
      }))

  return <MadeFiles files={files()} directory={props.directory} actions={actions} />
}

type MadeAction = { title: string; run: () => void }

/** The cards themselves, one for each file that is there. */
export function MadeFiles(props: {
  files: readonly string[]
  directory: string | undefined
  actions?: (path: string) => readonly MadeAction[]
}) {
  const t = useT()
  const files = () => props.files
  const links = useMarkdown()
  const platform = usePlatform()
  const server = useServer()
  const rhobear = useRhobear()
  const [there, setThere] = createSignal<readonly string[]>([])
  const [pages, setPages] = createSignal<readonly SharedPage[] | null | undefined>(undefined)
  const [pagesLoading, setPagesLoading] = createSignal(false)
  const [pagesFailed, setPagesFailed] = createSignal(false)

  // Only a chat on this computer: elsewhere the file is not here to open or to share.
  const local = () => platform.platform === "desktop" && server.isLocal

  const full = (path: string) => {
    if (/^(?:[\\/]|[A-Za-z]:[\\/])/.test(path)) return normalizePath(path)

    if (path.startsWith("~") || !props.directory) return undefined
    const mark = props.directory.includes("\\") ? "\\" : "/"

    return normalizePath(`${props.directory.replace(/[\\/]+$/, "")}${mark}${path.replace(/^\.[\\/]/, "")}`)
  }

  // A page is only ever shared from a .html or .htm file that is really here, inside the chat's own folder.
  const shareable = (path: string) => {
    if (!SHARING || !local() || !props.directory) return false
    const file = full(path)
    return file !== undefined && /\.html?$/i.test(file) && inFolder(file, props.directory)
  }

  const shareableFiles = createMemo(() => files().filter((path) => shareable(path)))

  let writes = 0

  const readPages = async () => {
    if (pagesLoading()) return
    const before = writes
    setPagesLoading(true)
    setPagesFailed(false)
    try {
      const answer = await rhobear.pages.list()
      // Asked before a link was made or taken back, it would bring the older state back.
      if (before === writes) setPages(answer ? answer.pages : null)
    } catch {
      setPagesFailed(true)
    } finally {
      setPagesLoading(false)
    }
  }

  createEffect(
    on(shareableFiles, (paths) => {
      if (paths.length && pages() === undefined && !pagesFailed()) void readPages()
    }),
  )

  // Coming back from the sign-in, or after an edit beside the chat, shows the new state without a restart.
  createEffect(() => {
    const again = () => {
      if (shareableFiles().length) void readPages()
    }
    window.addEventListener("focus", again)
    onCleanup(() => window.removeEventListener("focus", again))
  })

  const pathKey = (path: string) => {
    const key = path.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "")
    return /^[A-Za-z]:\//.test(key) || key.startsWith("//") ? key.toLowerCase() : key
  }

  const pageFor = (path: string) => {
    const file = full(path)
    const known = pages()
    if (!file || !known) return undefined
    const exact = known.find((page) => page.path === file)
    if (exact) return exact
    const key = pathKey(file)
    return known.find((page) => page.path !== undefined && pathKey(page.path) === key)
  }

  const mergePage = (page: SharedPage) => {
    writes++
    const current = pages() ?? []
    setPages([
      ...current.filter((item) => item.id !== page.id && (page.path === undefined || item.path !== page.path)),
      page,
    ])
    setPagesFailed(false)
  }

  const dropPage = (id: string) => {
    writes++
    const current = pages()
    if (current) setPages(current.filter((item) => item.id !== id))
  }

  const share = async (path: string): Promise<ShareAnswer> => {
    // Without a chat folder there is no Share button; should it go while the sheet is open, the sheet says so.
    if (!props.directory) return { page: null, reason: "unread" }

    const answer = await rhobear.pages.share({ path, folder: props.directory })
    // No answer at all means nobody is signed in any more: the sheet then asks for that.
    if (!answer) setPages(null)
    return answer ?? { page: null }
  }

  const takeBack = async (id: string): Promise<{ taken: boolean }> => {
    const answer = await rhobear.pages.takeBack({ pageID: id })
    return answer ?? { taken: false }
  }

  const openLink = (url: string) => {
    if (platform.openExternal) void Promise.resolve(platform.openExternal(url)).catch(() => {})
    else window.open(url, "_blank", "noopener,noreferrer")
  }

  createEffect(
    on(files, (paths) => {
      setThere([])
      let gone = false
      onCleanup(() => (gone = true))
      void Promise.all(paths.map(async (path) => ((await links?.localFileExists?.(path)) ? path : undefined))).then(
        (found) => !gone && setThere(found.filter((path) => path !== undefined)),
      )
    }),
  )

  const failed = () => showToast({ variant: "error", title: t("openrho.made.failed") })

  return (
    <For each={there()}>
      {(path) => {
        const file = () => full(path)
        const page = () => (shareable(path) ? pageFor(path) : undefined)
        return (
          <div class="rb-app or-chat-pull or-chat-made" data-component="openrho-made">
            <div class="rb-grow or-chat-made-words">
              <button type="button" class="or-chat-made-open" onClick={() => links?.openLocalFile?.(path)}>
                <span class="or-chat-branch-sign or-kind">{fileKind(path)}</span>
                <span class="rb-grow">
                  <b class="rb-ell">{fileName(path)}</b>
                  <small class="rb-ell">{t("openrho.made.beside")}</small>
                </span>
              </button>
              <Show when={page()?.takenDown}>
                <small class="or-chat-share-words">{t("openrho.made.share.takenDown")}</small>
              </Show>
              <Show when={!page()?.takenDown && page()}>
                {(shared) => (
                  <span class="or-chat-share-line">
                    <a
                      class="or-chat-share-link"
                      href={shared().url}
                      title={shared().url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => {
                        event.preventDefault()
                        openLink(shared().url)
                      }}
                    >
                      {shared().url.replace(/^https:\/\//, "")}
                    </a>
                    <Show when={shared().changed}>
                      <small class="or-chat-share-words">{t("openrho.made.share.changed")}</small>
                    </Show>
                  </span>
                )}
              </Show>
            </div>
            <span class="or-chat-branch-do or-chat-share-actions">
              <For each={props.actions?.(path)}>
                {(action) => (
                  <Button small kind="primary" onClick={action.run}>
                    {action.title}
                  </Button>
                )}
              </For>
              <Show when={local() && file()}>
                {(file) => (
                  <>
                    <Show when={platform.revealPath}>
                      {(reveal) => (
                        <Button small onClick={() => void reveal()(file()).then((ok) => ok || failed(), failed)}>
                          <Glyph name="folder" small />
                          {t("openrho.made.folder")}
                        </Button>
                      )}
                    </Show>
                    <Show when={platform.openPath}>
                      {(open) => (
                        <Button small onClick={() => void open()(file()).catch(failed)}>
                          {t("openrho.made.open")}
                        </Button>
                      )}
                    </Show>
                    <Show when={shareable(path) && file()}>
                      {(sharedPath) => (
                        <ShareMade
                          path={sharedPath()}
                          page={page()}
                          signedOut={pages() === null}
                          loading={pagesLoading()}
                          failed={pagesFailed()}
                          onOpen={() => void readPages()}
                          onShare={share}
                          onTakeBack={takeBack}
                          onShared={mergePage}
                          onTaken={dropPage}
                        />
                      )}
                    </Show>
                  </>
                )}
              </Show>
            </span>
          </div>
        )
      }}
    </For>
  )
}

/**
 * The small Share button and its sheet: the link once it is made, a copy, the way to take it back, and the one
 * sentence that says what the cloud answered when it would not make the link.
 */
function ShareMade(props: {
  path: string
  page: SharedPage | undefined
  signedOut: boolean
  loading: boolean
  failed: boolean
  onOpen: () => void
  onShare: (path: string) => Promise<ShareAnswer>
  onTakeBack: (id: string) => Promise<{ taken: boolean }>
  onShared: (page: SharedPage) => void
  onTaken: (id: string) => void
}) {
  const t = useT()
  const platform = usePlatform()
  const { copy, message } = useCopy()
  const [open, setOpen] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [problem, setProblem] = createSignal<ShareProblem>()
  const [taken, setTaken] = createSignal(false)
  // Kept while the chat is open: opening the sheet again says it again.
  const [missing, setMissing] = createSignal<readonly string[]>([])

  const label = () =>
    props.page && !props.page.takenDown
      ? props.page.changed
        ? t("openrho.made.share.update")
        : t("openrho.made.share.shared")
      : t("openrho.made.share")

  const close = () => setOpen(false)

  let frame: HTMLDivElement | undefined

  // The button that was pressed goes with the words around it. Without the focus the sheet hears no Escape.
  createEffect(
    on(
      () => [open(), taken(), problem(), props.page, props.loading, props.failed, props.signedOut],
      () =>
        queueMicrotask(() => {
          if (!frame?.isConnected || frame.contains(document.activeElement)) return
          frame.querySelector<HTMLElement>('[role="dialog"]')?.focus()
        }),
    ),
  )

  const show = () => {
    setProblem(undefined)
    setTaken(false)
    setOpen(true)
    props.onOpen()
  }

  const openLink = (url: string) => {
    if (platform.openExternal) void Promise.resolve(platform.openExternal(url)).catch(() => {})
    else window.open(url, "_blank", "noopener,noreferrer")
  }

  const link = (url: string) => (
    <a
      class="or-chat-share-link"
      href={url}
      title={url}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        event.preventDefault()
        openLink(url)
      }}
    >
      {url}
    </a>
  )

  const make = async () => {
    setBusy(true)
    setProblem(undefined)
    setTaken(false)
    try {
      const answer = await props.onShare(props.path)
      if (answer.page) {
        setMissing(answer.missing ?? [])
        props.onShared(answer.page)
      } else if (answer.reason || !props.signedOut) setProblem(answer.reason ?? "failed")
    } catch {
      setProblem("failed")
    } finally {
      setBusy(false)
    }
  }

  const takeBack = async () => {
    const page = props.page
    if (!page) return
    setBusy(true)
    setProblem(undefined)
    try {
      const answer = await props.onTakeBack(page.id)
      if (answer.taken) {
        setTaken(true)
        props.onTaken(page.id)
      } else {
        setProblem("takeBackFailed")
      }
    } catch {
      setProblem("takeBackFailed")
    } finally {
      setBusy(false)
    }
  }

  const problemText = (reason: ShareProblem) => t(shareProblemKey(reason))

  // "Try again" repeats what failed: a take-back, not a share.
  const retry = () => {
    if (problem() === "takeBackFailed" && props.page) void takeBack()
    else void make()
  }

  const view = () => {
    if (taken())
      return (
        <>
          <p role="status">{t("openrho.made.share.taken")}</p>
          <div class="or-row">
            <Button onClick={close}>{t("openrho.made.share.close")}</Button>
          </div>
        </>
      )

    const reason = problem()
    if (reason)
      return (
        <>
          <p class="or-bad" role="alert">
            {problemText(reason)}
          </p>
          <div class="or-row">
            <Button kind="primary" onClick={retry} busy={busy()}>
              {t("openrho.made.share.tryAgain")}
            </Button>
            <Button kind="plain" onClick={close}>
              {t("openrho.made.share.close")}
            </Button>
          </div>
        </>
      )

    if (props.signedOut)
      return (
        <>
          <SignedOut text={t("openrho.made.share.signIn")} />
          <div class="or-row">
            <Button kind="plain" onClick={close}>
              {t("openrho.made.share.close")}
            </Button>
          </div>
        </>
      )

    if (props.loading && !props.page)
      return (
        <p class="rb-note" role="status">
          {t("openrho.panel.loading")}
        </p>
      )

    if (props.failed && !props.page)
      return (
        <>
          <p class="or-bad" role="alert">
            {t("openrho.made.share.listFailed")}
          </p>
          <div class="or-row">
            <Button kind="primary" onClick={() => props.onOpen()}>
              {t("openrho.panel.retry")}
            </Button>
            <Button kind="plain" onClick={() => void make()} busy={busy()}>
              {t("openrho.made.share.make")}
            </Button>
            <Button kind="plain" onClick={close}>
              {t("openrho.made.share.close")}
            </Button>
          </div>
        </>
      )

    const page = props.page
    if (!page)
      return (
        <>
          <p>{t("openrho.made.share.lead")}</p>
          <div class="or-row">
            <Button kind="primary" onClick={() => void make()} busy={busy()}>
              {t("openrho.made.share.make")}
            </Button>
            <Button kind="plain" onClick={close}>
              {t("openrho.made.share.close")}
            </Button>
          </div>
        </>
      )

    if (page.takenDown)
      return (
        <>
          <p role="status">{t("openrho.made.share.takenDown")}</p>
          <div class="or-row">
            <Button onClick={close}>{t("openrho.made.share.close")}</Button>
          </div>
        </>
      )

    return (
      <>
        <p>{t("openrho.made.share.lead")}</p>
        <div class="or-chat-share-row">
          {link(page.url)}
          <Button small onClick={() => void copy(page.url)}>
            {t("openrho.made.share.copy")}
          </Button>
        </div>
        <Show when={message()}>
          <small class="or-chat-share-words" role="status">
            {message()}
          </small>
        </Show>
        <Show when={missing().length}>
          <p role="status">{t("openrho.made.share.missing", { names: missing().join(", ") })}</p>
        </Show>
        <p class="or-chat-share-words">{t("openrho.made.share.later")}</p>
        <Show when={page.changed}>
          <p class="or-chat-share-words">{t("openrho.made.share.changed")}</p>
        </Show>
        <div class="or-row">
          <Show when={page.changed}>
            <Button kind="primary" onClick={() => void make()} busy={busy()}>
              {t("openrho.made.share.update")}
            </Button>
          </Show>
          <Button kind="plain-danger" onClick={() => void takeBack()} busy={busy()}>
            {t("openrho.made.share.takeBack")}
          </Button>
          <Button kind="plain" onClick={close}>
            {t("openrho.made.share.close")}
          </Button>
        </div>
      </>
    )
  }

  return (
    <>
      <Button small onClick={show}>
        {label()}
      </Button>
      <Show when={open()}>
        <Portal>
          <div class="rb-app or-share-portal" ref={frame}>
            <Sheet title={t("openrho.made.share.title")} onClose={close}>
              {view()}
            </Sheet>
          </div>
        </Portal>
      </Show>
    </>
  )
}
