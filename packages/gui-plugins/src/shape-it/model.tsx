import { createMemo, createSignal, Show } from "solid-js"
import { createKeyed, usePlugin } from "@openrho/plugin/gui"
import type { FileViewerProps } from "@openrho/plugin/gui/file"
import { showToast } from "@openrho/ui/toast"
import { getFilename } from "@openrho/util/path"
import { besidePath, savesInPlace } from "./beside"
import type { Door } from "./door"
import type ModelEditor from "./index"
import Shaping from "./shaping"
import { loadDoor } from "./plug"
import Print from "./print"
import { asModel, printable } from "./printable"
import Standing from "./standing"

/** Files whose editor should open as soon as they show. */
export interface Wanted {
  has(path: string): boolean
  add(path: string): void
  take(path: string): void
}

/** A 3D file: first finished and turnable, and after "Shape it" the editor in its place. */
export default function ModelFile(props: FileViewerProps & { wanted: Wanted }) {
  const ctx = usePlugin<typeof ModelEditor>()
  const [door, setDoor] = createSignal<Door>()
  // The view belongs to the session it opened in, also while another one is routed.
  const session = ctx.sessions.current()
  const files = ctx.screen.current()?.file
  let busy = false

  const absolute = createMemo(() => {
    if (!session) return

    return /^([A-Za-z]:)?[\\/]/.test(props.path)
      ? props.path
      : `${session.directory.replace(/[\\/]+$/, "")}/${props.path}`
  })

  // An STL, or a slicer's project, stays as it is: a 3MF beside it is shaped in its place.
  const copy = async (bytes: Uint8Array) => {
    const from = absolute()

    if (!session?.location || !files || !from) throw new Error("The session has no folder")

    const editor = await loadDoor()
    const made = await asModel(editor, getFilename(props.path), bytes)
    const path = await besidePath(from, (candidate) => files.exists(candidate))

    await session.server.client.experimental.file.write({ location: session.location, path, payload: made })
    props.wanted.add(files.resolve(path))
    ctx.links.open({ href: path, session })
  }

  const open = async () => {
    if (busy) return
    busy = true

    try {
      if (!props.save || !(await savesInPlace(props.path, props.bytes))) await copy(props.bytes)
      else {
        // The finished model stays in sight until the editor is there.
        const editor = await loadDoor()

        setDoor(() => editor)
      }
    } catch {
      showToast({ variant: "error", title: ctx.t("openFailed") })
    } finally {
      busy = false
    }
  }

  const print = async (bytes: Uint8Array) => {
    const model = await printable(props.path, bytes)

    ctx.dialogs.open((dialog) => <Print model={model} close={() => dialog.close()} />)
  }

  // "Shape it" on the card in the chat, for a file that may show already.
  createKeyed(
    () => props.wanted.has(props.path) || undefined,
    () => {
      props.wanted.take(props.path)
      void open()
    },
  )

  return (
    <Show
      when={props.save && door()}
      keyed
      fallback={<Standing {...props} onOpen={() => void open()} onPrint={() => void print(props.bytes)} />}
    >
      {(editor) => (
        <Shaping
          path={props.path}
          bytes={props.bytes}
          onDetails={(details) => props.onDetails(details)}
          onError={(reason) => props.onError(reason)}
          save={props.save!}
          read={props.read}
          print={print}
          door={editor}
        />
      )}
    </Show>
  )
}
