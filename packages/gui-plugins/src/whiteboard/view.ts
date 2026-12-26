import { createElement, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { createRoot, type Root } from "react-dom/client"
import { CaptureUpdateAction, Excalidraw, MainMenu } from "@excalidraw/excalidraw"
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types"
import type { AppState, BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { makeReady, type LoadedFonts } from "./fonts"
import { merge, problem, readScene, sameScene, sceneKey, writeScene, type Scene, type SceneElement } from "./scene"

/** The words the board shows. They come from the plugin's own translations. */
export type WhiteboardWords = {
  loading: string
  name: string
  notSaved: string
  problem: string
}

export type WhiteboardProps = {
  /** The file as it is on disk now. A new array is a reloaded file. */
  bytes: Uint8Array
  /** Writes the file's new bytes to the path that is open. Omit it to show a board that cannot save. */
  save?(bytes: Uint8Array): Promise<void>
  /** Reads the file as it is on disk at this moment, so a save never writes over a change nobody told the board of. */
  read?(): Promise<Uint8Array>
  /** Opens a link a person pressed, through the app. */
  openLink?(href: string): void
  /** Excalidraw's own handle, once it is there. For looking at what the board really holds. */
  onReady?(api: ExcalidrawImperativeAPI): void
  words: WhiteboardWords
}

export type WhiteboardHandle = {
  /** Hands the board a newer file. Bytes equal to the last save change nothing. */
  setBytes(bytes: Uint8Array): void
  /** Saves what changed, then unmounts the board. */
  dispose(): void
}

type Channel = {
  get(): Uint8Array
  set(bytes: Uint8Array): void
  subscribe(listener: (bytes: Uint8Array) => void): () => void
  clear(): void
}

function channel(initial: Uint8Array): Channel {
  let value = initial
  const listeners = new Set<(bytes: Uint8Array) => void>()

  return {
    get: () => value,
    set(next) {
      value = next
      listeners.forEach((listener) => listener(next))
    },
    subscribe(listener) {
      listeners.add(listener)
      listener(value)

      return () => listeners.delete(listener)
    },
    clear: () => listeners.clear(),
  }
}

function sameBytes(a: Uint8Array | null, b: Uint8Array | null) {
  if (!a || !b || a.byteLength !== b.byteLength) return false

  if (a === b) return true

  for (let index = 0; index < a.byteLength; index++) if (a[index] !== b[index]) return false

  return true
}

function theme(): "light" | "dark" {
  const root = document.documentElement
  // The app's own choice; `data-theme` holds the name of its colours.
  const named = root.dataset.colorScheme

  if (named === "dark" || named === "light") return named

  if (root.classList.contains("dark")) return "dark"

  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

function subscribeTheme(listener: () => void) {
  const observer = new MutationObserver(listener)
  const media = window.matchMedia?.("(prefers-color-scheme: dark)")

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-color-scheme", "class"],
  })
  media?.addEventListener("change", listener)

  return () => {
    observer.disconnect()
    media?.removeEventListener("change", listener)
  }
}

const empty: Scene = { elements: [], short: [], appState: {}, files: {}, rest: {} }

/** Excalidraw may change the objects it was given, so a snapshot kept for comparing or merging is a copy. */
function copy(elements: readonly SceneElement[]) {
  return structuredClone(elements) as SceneElement[]
}

type Loaded = {
  elements: readonly SceneElement[]
  appState: Record<string, unknown>
  files: Record<string, unknown>
}

/** The only app state fields a file may set; every other one is Excalidraw's own and stays out. */
type ViewState = {
  viewBackgroundColor?: string
  scrollX?: number
  scrollY?: number
  zoom?: { value: number }
  gridSize?: number | null
  gridModeEnabled?: boolean
  gridStep?: number
}

/**
 * Reads the view fields a file may set, checked; every other app state is Excalidraw's own and stays out.
 * A file is untrusted: `newElement` in it crashes the render, and `viewModeEnabled` makes the board read-only.
 */
function viewState(appState: Record<string, unknown>): ViewState {
  const next: ViewState = {}

  if (typeof appState.viewBackgroundColor === "string") next.viewBackgroundColor = appState.viewBackgroundColor

  if (typeof appState.scrollX === "number" && Number.isFinite(appState.scrollX)) next.scrollX = appState.scrollX

  if (typeof appState.scrollY === "number" && Number.isFinite(appState.scrollY)) next.scrollY = appState.scrollY

  if (appState.gridSize === null) next.gridSize = null
  else if (typeof appState.gridSize === "number" && Number.isFinite(appState.gridSize))
    next.gridSize = appState.gridSize

  if (typeof appState.gridModeEnabled === "boolean") next.gridModeEnabled = appState.gridModeEnabled

  if (typeof appState.gridStep === "number" && Number.isFinite(appState.gridStep)) next.gridStep = appState.gridStep

  const zoom = appState.zoom

  if (typeof zoom === "object" && zoom !== null) {
    const value = (zoom as { value?: unknown }).value

    if (typeof value === "number" && Number.isFinite(value)) next.zoom = { value }
  }

  return next
}

function hasView(appState: Record<string, unknown>) {
  const clean = viewState(appState)

  return typeof clean.scrollX === "number" && typeof clean.scrollY === "number"
}

/** A picture Excalidraw can take: an untrusted file may name anything in its files map. */
function picture(value: unknown): value is BinaryFileData {
  if (typeof value !== "object" || value === null) return false

  const file = value as { dataURL?: unknown; mimeType?: unknown }

  // A board keeps its pictures in the file as data URLs; an address would make the app contact another computer.
  return (
    typeof file.dataURL === "string" &&
    file.dataURL.startsWith("data:image/") &&
    typeof file.mimeType === "string" &&
    file.mimeType.startsWith("image/")
  )
}

/**
 * A whiteboard in React, mounted by `board.tsx`.
 *
 * The file is the only source of truth. What comes from it is applied with `CaptureUpdateAction.NEVER`, so it never
 * joins the person's undo. What the person changes is saved about half a second after the last real change, one save at
 * a time, and at once when the view closes. A save that fails says so once and is tried again, while the board keeps
 * everything in memory.
 */
function Board(props: WhiteboardProps & { source: Channel }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [saveFailure, setSaveFailure] = useState(false)
  const [ready, setReady] = useState(false)
  const dark = useSyncExternalStore<"light" | "dark">(subscribeTheme, theme, () => "light")

  const fonts = useRef<LoadedFonts>(new Map())
  const api = useRef<ExcalidrawImperativeAPI | null>(null)
  const scene = useRef<Scene>(empty)
  const base = useRef<readonly SceneElement[]>([])
  const saved = useRef<readonly SceneElement[]>([])
  const savedBytes = useRef<Uint8Array | null>(null)
  const lastSeen = useRef("")

  // What the board showed last. Saving reads this and never the board: when the view closes, Excalidraw has emptied
  // itself before the last save runs, and an empty board would be written over the person's drawing.
  const live = useRef<{
    elements: readonly SceneElement[]
    appState?: AppState
    files: Record<string, unknown>
  } | null>(null)

  const tries = useRef(0)
  // The file's watcher hands our own saves back, sometimes one that a later save has replaced already. Drawing that
  // would take the person's newest change away.
  const echoes = useRef<{ bytes: Uint8Array; until: number }[]>([])
  // A file that came while it could not be drawn, and the pieces its writer started from.
  const pending = useRef<{ bytes: Uint8Array; from?: readonly SceneElement[]; covered?: boolean } | null>(null)
  // The file the board opens with. A newer one takes its place until the board stands.
  const opening = useRef<Uint8Array | null>(null)
  const opened = useRef(false)
  const applying = useRef(false)
  const working = useRef(false)
  const firstChange = useRef(true)
  const pressed = useRef(false)
  const saving = useRef(false)
  const again = useRef(false)
  const closing = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const disposed = useRef(false)

  // A timer or a promise runs after a later render, so it reads the function of the moment from a ref rather than the
  // one that happened to be current when it was scheduled.
  const flushRef = useRef<(close: boolean) => Promise<void>>(async () => undefined)
  const applyRef = useRef<(bytes: Uint8Array, from?: readonly SceneElement[]) => Promise<void>>(async () => undefined)
  const takeRef = useRef<() => boolean>(() => true)
  const receiveRef = useRef<(bytes: Uint8Array) => void>(() => undefined)

  const clearTimer = () => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current)
      timer.current = undefined
    }
  }

  const busy = () => {
    const state = api.current?.getAppState()

    return (
      pressed.current ||
      !!state?.editingTextElement ||
      !!state?.newElement ||
      !!state?.multiElement ||
      !!state?.resizingElement
    )
  }

  const wait = (bytes: Uint8Array) => {
    // While an earlier file is being drawn, the next one was written on top of that one, not on what is here now.
    pending.current = { bytes, from: working.current ? undefined : (pending.current?.from ?? base.current) }
    schedule()
  }

  /** Draws the file that waited. False while the person, a save or another file is still in the way. */
  const take = () => {
    const file = pending.current

    if (!file) return true

    if (!ready || !api.current || disposed.current || saving.current || working.current || busy()) return false

    // The file stays in `pending` until `apply` has merged it: a close in that window must still save it. `apply`
    // clears it, whether it merged or gave up.
    if (sameBytes(file.bytes, savedBytes.current)) pending.current = null
    else void applyRef.current(file.bytes, file.from)

    return true
  }

  const schedule = () => {
    clearTimer()
    timer.current = window.setTimeout(() => {
      timer.current = undefined
      void flushRef.current(false)
    }, 500)
  }

  /**
   * Looks for a file on disk the board has not joined yet; it then waits like one that was handed over. No watcher
   * speaks for a file outside the project's folder, and any watcher can miss a change.
   */
  const look = async () => {
    // A file that cannot be read is no reason to keep the person's drawing back: the save itself says what is wrong.
    const bytes = await props.read?.().catch(() => undefined)

    if (!bytes?.byteLength || problem(bytes) || sameBytes(bytes, savedBytes.current)) return

    pending.current = { bytes, from: pending.current?.from ?? base.current }
  }

  const flush = async (close: boolean) => {
    const write = props.save

    // The file that is being merged owns the close: its `finally` saves when it is done.
    if (working.current) {
      if (!close) schedule()

      return
    }

    // A file that waits is joined first. Saving now would write over it, and then join it with the wrong start.
    if (pending.current && !close) {
      take()
      schedule()

      return
    }

    if (!live.current || !write) return

    if (pressed.current && !close) {
      schedule()

      return
    }

    if (saving.current) {
      again.current = true

      return
    }

    // A save that was running wrote over the agent's file. Closing now would lose it, also when nothing else changed.
    if (
      sameScene({ elements: saved.current, short: [] }, { elements: live.current.elements, short: [] }) &&
      !(close && pending.current?.covered)
    )
      return
    saving.current = true

    if (props.read) {
      await look()
      // What changed while the file was read is in `live`, which is read below. A second save after a close would
      // write the person's side alone.
      again.current = false

      // The board draws the file first and then saves both. Once the view has closed, this save joins them itself.
      if (pending.current && !closing.current) {
        saving.current = false
        take()
        schedule()

        return
      }
    }

    const { appState: state } = live.current
    let elements = live.current.elements
    let files = live.current.files
    const late = pending.current

    // The view closes while the agent's file is still waiting: both go into this last save.
    if (late && !problem(late.bytes) && late.bytes.byteLength) {
      pending.current = null
      const start = late.from ?? base.current
      const incoming = readScene(late.bytes)

      try {
        elements = merge({
          base: start,
          mine: elements,
          theirs: await makeReady(incoming, start, fonts.current),
        })
        // The pieces the agent added may name pictures; their bytes have to be in this file too.
        files = { ...files, ...Object.fromEntries(Object.entries(incoming.files).filter(([, file]) => picture(file))) }
      } catch {
        // A file that cannot be read is not worth losing the person's drawing.
      }
    }

    const current = scene.current

    const appState = {
      ...current.appState,
      // The person's view is the one that comes back, not the one an agent's file happened to carry.
      ...(state && {
        scrollX: state.scrollX,
        scrollY: state.scrollY,
        zoom: state.zoom,
        viewBackgroundColor: state.viewBackgroundColor,
        gridSize: state.gridSize,
        gridModeEnabled: state.gridModeEnabled,
        gridStep: state.gridStep,
      }),
    }

    const snapshot = copy(elements)
    const bytes = writeScene({ ...current, elements: snapshot, short: [], appState, files })

    if (!disposed.current) setSaveFailure(false)

    try {
      await write(bytes)
    } catch {
      saving.current = false
      // The next try joins the agent's file again.
      pending.current ??= late

      if (!disposed.current) setSaveFailure(true)

      // A file that arrived while this save was running still reaches the board: the person sees the agent's change
      // even while saving is failing, and the retry below writes both changes when it works.
      take()

      // After the view closed nobody sees the line any more, so it is tried for half a minute and then given up.
      if (!disposed.current || tries.current++ < 20)
        window.setTimeout(() => void flushRef.current(closing.current), 1500)

      return
    }

    if (pending.current) pending.current.covered = true

    saved.current = snapshot
    base.current = snapshot
    savedBytes.current = bytes
    echoes.current = [...echoes.current.slice(-9), { bytes, until: Date.now() + 5000 }]
    scene.current = { ...current, elements: snapshot, short: [], appState, files }
    saving.current = false

    if (!disposed.current) setSaveFailure(false)

    if (again.current) {
      again.current = false
      void flushRef.current(closing.current)

      return
    }

    if (disposed.current) return

    if (pending.current) {
      take()
      schedule()

      return
    }

    if (!sameScene({ elements: snapshot, short: [] }, { elements: live.current?.elements ?? [], short: [] })) schedule()
  }

  const apply = async (bytes: Uint8Array, from?: readonly SceneElement[]) => {
    const board = api.current

    if (!board || working.current) {
      wait(bytes)

      return
    }

    const start = from ?? base.current

    working.current = true

    try {
      if (problem(bytes)) {
        setNotice(props.words.problem)

        return
      }

      const incoming = readScene(bytes)

      // A file that is being written can be read while it is still empty. That is not "take everything away".
      if (!bytes.byteLength) return

      let elements: SceneElement[]

      try {
        elements = await makeReady(incoming, start, fonts.current)
      } catch {
        setNotice(props.words.problem)

        return
      }

      if (!api.current) return

      // After the view closes, Excalidraw is gone; the closing save writes what this file adds to what the person
      // last had, which is in `live`.
      const mine = (disposed.current
        ? (live.current?.elements ?? base.current)
        : board.getSceneElementsIncludingDeleted()) as unknown as SceneElement[]

      let merged: SceneElement[]

      try {
        merged = merge({ base: start, mine, theirs: elements })
      } catch {
        setNotice(props.words.problem)

        return
      }

      // Pictures the agent added have to be known before the pieces that point at them are drawn.
      const known = (disposed.current ? (live.current?.files ?? {}) : board.getFiles()) as unknown as Record<
        string,
        unknown
      >

      const fresh = Object.entries(incoming.files).filter(([id, file]) => !known[id] && picture(file))

      if (fresh.length && !disposed.current) {
        try {
          board.addFiles(fresh.map(([, file]) => file as BinaryFileData))
        } catch {
          // A broken picture is not worth losing the board; the pieces that do not use it still arrive.
        }
      }

      const file = copy(elements)

      base.current = file
      saved.current = file
      savedBytes.current = bytes
      scene.current = { ...incoming, elements: merged, short: [] }
      lastSeen.current = sceneKey(merged)

      if (disposed.current) {
        // The board is gone, so nothing is drawn; the closing save writes this merge with the person's last view.
        live.current = {
          elements: merged,
          appState: live.current?.appState,
          files: { ...(live.current?.files ?? {}), ...Object.fromEntries(fresh) },
        }
      } else {
        applying.current = true

        try {
          board.updateScene({
            elements: merged as unknown as ExcalidrawElement[],
            captureUpdate: CaptureUpdateAction.NEVER,
          })
        } finally {
          // Left on, it would keep every later change of the person from being saved.
          applying.current = false
        }

        live.current = {
          elements: board.getSceneElementsIncludingDeleted() as unknown as SceneElement[],
          appState: board.getAppState(),
          files: board.getFiles(),
        }
        setNotice(null)

        if (!sameScene({ elements: merged, short: [] }, { elements, short: [] })) schedule()
      }
    } finally {
      working.current = false

      // The file has been merged or given up on; a newer one that arrived meanwhile is still waiting.
      if (pending.current && sameBytes(pending.current.bytes, bytes)) pending.current = null

      // A close during the merge: the last save now owns the file, with what this one added.
      if (disposed.current && closing.current) void flushRef.current(true)
      // A newer file that arrived while this one was being made full must not wait for the next click.
      else if (pending.current && !take()) schedule()
    }
  }

  const receive = (bytes: Uint8Array) => {
    if (disposed.current) return

    if (!opened.current) {
      void open(bytes)

      return
    }

    if (sameBytes(bytes, savedBytes.current)) return
    if (echoes.current.some((echo) => echo.until > Date.now() && sameBytes(bytes, echo.bytes))) return

    wait(bytes)
    take()
  }

  /**
   * Opens the board with a file. An agent's file can be read half written: then the board says so, and opens with the
   * whole one as soon as that is there.
   */
  const open = async (bytes: Uint8Array) => {
    opening.current = bytes

    if (problem(bytes)) {
      setFailure(props.words.problem)

      return
    }

    const parsed = readScene(bytes)
    const elements = await makeReady(parsed, [], fonts.current).catch(() => undefined)

    if (disposed.current || opening.current !== bytes) return

    if (!elements) {
      setFailure(props.words.problem)

      return
    }

    const file = copy(elements)

    opened.current = true
    scene.current = { ...parsed, elements, short: [] }
    base.current = file
    saved.current = file
    savedBytes.current = bytes
    lastSeen.current = sceneKey(elements)
    setFailure(null)
    setLoaded({ elements, appState: parsed.appState, files: parsed.files })
  }

  flushRef.current = flush
  applyRef.current = apply
  takeRef.current = take
  receiveRef.current = receive

  // The button may come up anywhere, also outside the board.
  useEffect(() => {
    window.addEventListener("pointerup", afterPress, true)
    window.addEventListener("pointercancel", afterPress, true)

    return () => {
      window.removeEventListener("pointerup", afterPress, true)
      window.removeEventListener("pointercancel", afterPress, true)
    }
    // It works on refs only, so one listener serves every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const stop = props.source.subscribe((bytes) => receiveRef.current(bytes))

    return stop
  }, [props.source])

  useEffect(() => {
    void open(props.source.get())

    return () => {
      disposed.current = true
      closing.current = true
      clearTimer()
      void flushRef.current(true)
    }
    // The file that opened is the one that mounts the board; later files come through the channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const started = (value: ExcalidrawImperativeAPI) => {
    api.current = value
    props.onReady?.(value)
    setReady(true)

    // The callback runs while Excalidraw is still mounting, before its canvas has a size. Fitting now would measure
    // nothing and would call into the app before it can take an update, so it waits for two frames.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (disposed.current) return

        const state = scene.current

        if (!hasView(state.appState) && state.elements.length) {
          value.scrollToContent(value.getSceneElements(), {
            fitToContent: true,
            viewportZoomFactor: 0.9,
            animate: false,
            // Excalidraw's tools lie over the board: above (in two rows on a narrow one), below and at the right edge.
            canvasOffsets: { top: value.getAppState().width < 480 ? 112 : 70, bottom: 70, left: 12, right: 48 },
          })

          const zoom = value.getAppState().zoom.value

          if (zoom < 0.1)
            value.updateScene({
              appState: { zoom: { value: 0.1 } } as unknown as AppState,
              captureUpdate: CaptureUpdateAction.NEVER,
            })
        }

        if (pending.current) schedule()
      }),
    )
  }

  const change = (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
    const now = elements as unknown as SceneElement[]

    live.current = { elements: now, appState, files }

    if (applying.current) return

    // The first change is Excalidraw making the loaded file its own, before the person touched anything. It is the
    // starting point, not an edit, so opening a board never rewrites the file on its own.
    if (firstChange.current) {
      firstChange.current = false
      const first = copy(now)

      saved.current = first
      base.current = first
      lastSeen.current = sceneKey(now)

      return
    }

    const fingerprint = sceneKey(now)

    if (fingerprint === lastSeen.current) return

    lastSeen.current = fingerprint

    if (sameScene({ elements: saved.current, short: [] }, { elements: now, short: [] })) {
      clearTimer()

      return
    }

    schedule()
  }

  const afterPress = () => {
    pressed.current = false
    window.setTimeout(() => void takeRef.current(), 0)
  }

  if (failure) return createElement("div", { className: "whiteboard-failure", role: "status" }, failure)

  if (!loaded) return createElement("div", { className: "whiteboard-loading", role: "status" }, props.words.loading)

  return createElement(
    "div",
    { className: "whiteboard-shell" },
    createElement(
      "div",
      {
        className: "whiteboard-canvas",
        onPointerDownCapture: () => {
          pressed.current = true
        },
        onBlurCapture: () => window.setTimeout(() => void takeRef.current(), 0),
        onKeyUpCapture: () => void takeRef.current(),
      },
      createElement(Excalidraw, {
        excalidrawAPI: started,
        initialData: {
          elements: loaded.elements as unknown as ExcalidrawElement[],
          appState: {
            ...viewState(loaded.appState),
            viewBackgroundColor:
              typeof loaded.appState.viewBackgroundColor === "string" ? loaded.appState.viewBackgroundColor : "#ffffff",
          } as Partial<AppState>,
          files: Object.fromEntries(Object.entries(loaded.files).filter(([, file]) => picture(file))) as BinaryFiles,
        },
        onChange: change,
        theme: dark,
        name: props.words.name,
        // No live collaboration, no share to excalidraw.com, no embedded pages and no AI: a board is the person's file.
        isCollaborating: false,
        validateEmbeddable: false,
        aiEnabled: false,
        UIOptions: {
          canvasActions: {
            // A background-only change is app state, not a piece, so it would not be saved; the file's own colour stays.
            changeViewBackgroundColor: false,
            loadScene: false,
            saveToActiveFile: false,
            export: { saveFileToDisk: true },
          },
        },
        onLinkOpen: (element, event) => {
          event.preventDefault()

          if (element.link) props.openLink?.(element.link)
        },
        // Excalidraw's own menu without its links to websites.
        children: createElement(
          MainMenu,
          null,
          ...[
            MainMenu.DefaultItems.Export,
            MainMenu.DefaultItems.SaveAsImage,
            MainMenu.DefaultItems.SearchMenu,
            MainMenu.DefaultItems.Help,
            MainMenu.DefaultItems.ClearCanvas,
          ].map((item, key) => createElement(item, { key })),
        ),
      }),
    ),
    notice ? createElement("div", { className: "whiteboard-line", role: "status" }, notice) : null,
    saveFailure ? createElement("div", { className: "whiteboard-line", role: "status" }, props.words.notSaved) : null,
  )
}

/** Mounts the board in a plain element. React never renders outside this element. */
export function mountWhiteboard(host: HTMLElement, props: WhiteboardProps): WhiteboardHandle {
  const source = channel(props.bytes)
  const root: Root = createRoot(host)

  root.render(createElement(Board, { ...props, source }))

  return {
    setBytes: (bytes) => source.set(bytes),
    dispose: () => {
      source.clear()
      root.unmount()
    },
  }
}
