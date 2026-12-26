import { lazy, Suspense } from "solid-js"
import { Loader } from "@openrho/ui/loader"
import { showToast } from "@openrho/ui/toast"
import { bindPlugin, CodeBlockAction, Style, type Plugin } from "@openrho/plugin/gui"
import { FileViewer, type FileViewerProps } from "@openrho/plugin/gui/file"
import type { ArtifactKind } from "@openrho/util/artifact"
import type Whiteboard from "./index"
import { problem, writeScene, type SceneElement } from "./scene"

const setup: Plugin.Setup<typeof Whiteboard> = (ctx) => {
  // Excalidraw, React and their look load with the first board. Lazy runs this once, so the look is added once.
  const Board = lazy(async () => {
    const [board, styles] = await Promise.all([import("./board"), import("./styles")])

    ctx.add(Style, styles.default)

    return board
  })

  ctx.add(FileViewer, {
    kinds: ["whiteboard"] as ArtifactKind[],
    // Bytes no board can open fail here, before Excalidraw and its fonts load.
    problem: (bytes) => (problem(bytes) ? ctx.t("problem.format") : undefined),
    View: bindPlugin((props: FileViewerProps) => (
      <Suspense
        fallback={
          <div class="flex min-h-0 flex-1 items-center justify-center">
            <Loader />
          </div>
        }
      >
        <Board {...props} />
      </Suspense>
    )),
  })

  // "Open as whiteboard" sits beside Copy on a diagram in the chat. It turns the same pele drawing into a file and
  // opens it, leaving the chat's picture alone; no old mermaid package runs in the app's window.
  ctx.add(CodeBlockAction, {
    id: "open",
    languages: ["mermaid"],
    icon: "pencil-line",
    get title() {
      return ctx.t("openAsWhiteboard")
    },
    order: -1,
    run: async (input) => {
      // Pele and Excalidraw load only when the button is pressed; a session that never opens a board pays nothing.
      const [{ diagramName, fromDiagram }, { makeFull }] = await Promise.all([
        import("./from-diagram"),
        import("./fonts"),
      ])

      const pieces = await fromDiagram(input.code)

      if (!pieces) {
        showToast({ title: ctx.t("diagram.unsupported") })

        return
      }

      const session = input.session
      const files = ctx.screen.current()?.file

      if (!session || !files || !session.location) {
        showToast({ variant: "error", title: ctx.t("diagram.failed") })

        return
      }

      let elements: SceneElement[]

      try {
        elements = (await makeFull(pieces as unknown as SceneElement[])) as unknown as SceneElement[]
      } catch {
        showToast({ variant: "error", title: ctx.t("diagram.failed") })

        return
      }

      const base = diagramName(input.code)
      const directory = session.directory.replace(/[\\/]+$/, "")
      let name = `${base}.excalidraw`

      // A diagram never writes over a board that is already there.
      for (let number = 2; await files.exists(`${directory}/${name}`); number++) name = `${base} ${number}.excalidraw`

      const path = `${directory}/${name}`

      const bytes = writeScene({
        elements,
        short: [],
        appState: { viewBackgroundColor: "#ffffff" },
        files: {},
        rest: {},
      })

      try {
        await session.server.client.experimental.file.write({ location: session.location, path, payload: bytes })
      } catch {
        showToast({ variant: "error", title: ctx.t("diagram.failed") })

        return
      }

      ctx.links.open({ href: path, session })
    },
  })
}

export default setup
