import { Show } from "solid-js"
import { Menu } from "@openrho/ui/menu"
import { getFilename } from "@openrho/util/path"
import { fileManagerApp } from "@/home/projects/file-manager"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { formatServerError } from "@/runtime/server/errors"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { showToast } from "@/shell/notifications/toast"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { writeClipboardText } from "./clipboard"
import { Glyph } from "./kit"
import { thisComputer } from "./model"
import { usePlaceWords } from "./use-place"
import { useT } from "./use-t"

/**
 * Where a running chat works, in its top line: the same words as on the pill it was started with. A press shows the
 * whole path, copies it and, on the computer the person sits at, opens the folder.
 */
export function PlaceHead(props: { entry: InboxEntry; session: InboxEntry["session"] }) {
  const t = useT()
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useServers()
  const words = usePlaceWords()
  const directory = () => props.session.location.directory

  const label = () => {
    const several = servers.visible.length > 1
    const projects = props.entry.ctx.projects.list()

    // A copy of a project (a worktree) has a made-up name: the project's own says where the chat works.
    const project = /[/\\]worktree[/\\]/.test(directory())
      ? projects.find((item) => item.id === props.session.projectID)
      : undefined

    if (project) return t("openrho.where.copyOf", { name: getFilename(project.worktree) })

    return words.label({
      server: props.entry,
      directory: directory(),
      known: projects.map((item) => item.worktree),
      several,
    })
  }

  // Opening a folder only makes sense on the computer the app runs on.
  const reveal = () => {
    const conn = props.entry.conn
    const open = platform.revealPath

    if (platform.platform !== "desktop" || !open || !thisComputer(conn, ServerConnection.http(conn)?.url)) return

    return () =>
      void open(directory()).catch((error) =>
        showToast({ variant: "error", title: formatServerError(error, language.t) }),
      )
  }

  const copy = () =>
    void Promise.resolve(platform.writeClipboardText?.(directory()) ?? writeClipboardText(directory()))
      .then(() => showToast({ title: language.t("common.copied"), description: directory() }))
      .catch((error) => showToast({ variant: "error", title: formatServerError(error, language.t) }))

  return (
    <Menu modal={false} placement="bottom-start" gutter={4}>
      <Menu.Trigger
        as="button"
        type="button"
        class="or-pill or-clear or-place-chip"
        title={directory()}
        data-component="openrho-chat-place"
      >
        <Glyph name="folder" small />
        <span>{label()}</span>
        <Glyph name="down" small />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content class="or-place-card" aria-label={t("openrho.where.start")}>
          <p class="or-place-path">
            <bdi dir="ltr">{directory()}</bdi>
          </p>
          <Menu.Item onSelect={copy}>{language.t("session.location.copyPath")}</Menu.Item>
          <Show when={reveal()}>
            {(open) => (
              <Menu.Item onSelect={() => open()()}>
                {language.t(fileManagerApp(platform.os ?? "unknown").actionLabel)}
              </Menu.Item>
            )}
          </Show>
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}
