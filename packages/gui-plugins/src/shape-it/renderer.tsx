import { createSignal, lazy, Suspense } from "solid-js"
import { Loader } from "@openrho/ui/loader"
import { bindPlugin, Style, type Plugin } from "@openrho/plugin/gui"
import { FileAction, FileViewer, type FileViewerProps } from "@openrho/plugin/gui/file"
import type ModelEditor from "./index"

const setup: Plugin.Setup<typeof ModelEditor> = (ctx) => {
  // The 3D engine and its look load with the first model. Lazy runs this once, so the look is added once.
  const ModelFile = lazy(async () => {
    const [model, styles] = await Promise.all([import("./model"), import("./styles")])

    ctx.add(Style, styles.default)

    return model
  })

  // The files whose editor was asked for from a card, until their view takes them. A file that could not be opened has
  // no view, so a wish ends by itself: the editor must not open unasked later.
  const [paths, setPaths] = createSignal<readonly string[]>([])

  const wanted = {
    has: (path: string) => paths().includes(path),
    add: (path: string) => {
      setPaths((now) => [...now, path])
      setTimeout(() => wanted.take(path), 60_000)
    },
    take: (path: string) => setPaths((now) => now.filter((item) => item !== path)),
  }

  ctx.add(FileViewer, {
    kinds: ["model"],
    View: bindPlugin((props: FileViewerProps) => (
      <Suspense
        fallback={
          <div class="flex min-h-0 flex-1 items-center justify-center">
            <Loader />
          </div>
        }
      >
        <ModelFile {...props} wanted={wanted} />
      </Suspense>
    )),
  })

  // The card of a model the agent made in the chat.
  ctx.add(FileAction, {
    id: "shape",
    kinds: ["model"],
    get title() {
      return ctx.t("open")
    },
    run: (input) => {
      const files = ctx.screen.current()?.file

      if (files) wanted.add(files.resolve(input.path))
      ctx.links.open({ href: input.path, session: input.session })
    },
  })
}

export default setup
