import { getDirectory, getFilename } from "@openrho/util/path"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, Switch, Match } from "solid-js"
import type { ForYou } from "@openrho/schema/for-you"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"
import { useT } from "../use-t"

/** Reads one file of a card from the chat's own machine; the lab passes its own reader. */
export type ReadCardFile = (entry: InboxEntry, file: ForYou.File, signal: AbortSignal) => Promise<Blob | undefined>

/** The card says what the file is; the bytes come from the chat's own machine. */
export const readCardFile: ReadCardFile = async (entry, file, signal) => {
  const bytes = await entry.ctx.sdk.api.file.read(
    { path: getFilename(file.path), location: { directory: getDirectory(file.path) } },
    { signal },
  )

  return new Blob([new Uint8Array(bytes)], { type: file.mime })
}

const name = (path: string) => path.split(/[\\/]/).pop() || path

/** The pictures, films and recordings of a card, read only when the card is on screen. */
export function CardMedia(props: { entry: InboxEntry; files: readonly ForYou.File[]; read: ReadCardFile }) {
  // The card is decoded again whenever a chat changes; the same files must not be read again for that.
  const files = createMemo(() => props.files, undefined, {
    equals: (a, b) =>
      a.length === b.length && a.every((file, index) => file.path === b[index]?.path && file.mime === b[index]?.mime),
  })

  return (
    <div class="openrho-for-you-media">
      <For each={files()}>
        {(file) => <CardFile entry={props.entry} file={file} read={props.read} />}
      </For>
    </div>
  )
}

function CardFile(props: { entry: InboxEntry; file: ForYou.File; read: ReadCardFile }) {
  const t = useT()
  const [src, setSrc] = createSignal<string>()
  const [failed, setFailed] = createSignal(false)
  let url: string | undefined

  const release = () => {
    if (!url) return
    URL.revokeObjectURL(url)
    url = undefined
  }

  onCleanup(release)

  createEffect(
    on(
      () => `${props.entry.session.id}\u0000${props.file.path}`,
      () => {
        const controller = new AbortController()
        setSrc(undefined)
        setFailed(false)

        void props.read(props.entry, props.file, controller.signal).then(
          (blob) => {
            if (controller.signal.aborted) return

            if (!blob) return setFailed(true)
            release()
            url = URL.createObjectURL(blob)
            setSrc(url)
          },
          () => {
            if (!controller.signal.aborted) setFailed(true)
          },
        )

        onCleanup(() => controller.abort())
      },
    ),
  )

  return (
    <Show
      when={src()}
      fallback={
        <p class="openrho-for-you-file" role={failed() ? "alert" : "status"}>
          {t(failed() ? "openrho.forYou.file.failed" : "openrho.forYou.file.loading", { name: name(props.file.path) })}
        </p>
      }
    >
      {(source) => (
        <Switch>
          <Match when={props.file.mime.startsWith("video/")}>
            <video class="openrho-for-you-film" src={source()} controls preload="metadata" />
          </Match>
          <Match when={props.file.mime.startsWith("audio/")}>
            <audio class="openrho-for-you-sound" src={source()} controls preload="metadata" />
          </Match>
          <Match when={true}>
            <img class="openrho-for-you-picture" src={source()} alt={name(props.file.path)} />
          </Match>
        </Switch>
      )}
    </Show>
  )
}
