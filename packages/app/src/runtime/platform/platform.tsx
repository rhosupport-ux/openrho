import { createSimpleContext } from "@openrho/ui/context"
import type { AsyncStorage, SyncStorage } from "@solid-primitives/storage"
import type { Accessor } from "solid-js"
import type { DesktopMenuAction, DesktopZoomLevel } from "@/shell/commands/desktop-menu"
import type { DraftStore } from "@/runtime/persistence/drafts"
import type { NoticePresenter, Slicer } from "@openrho/plugin/gui"
import type { Bridge } from "@openrho/plugin/gui/host"
import type { DictationPlatform } from "./dictation"
import type { EarPlatform } from "./ear"
import type { VoicePlatform } from "./voice"

type PickerPaths = string | string[] | null

type OpenDirectoryPickerOptions = { title?: string; multiple?: boolean }

type OpenAttachmentPickerOptions = {
  title?: string
  multiple?: boolean
  accept?: string[]
  extensions?: string[]
  defaultPath?: string
}

type OpenFilePathPickerOptions = { title?: string; multiple?: boolean; extensions?: string[] }

type SaveFilePickerOptions = { title?: string; defaultPath?: string }

type PlatformName = "web" | "desktop"

type DesktopOS = "macos" | "windows" | "linux"

/** The command in the terminal, as the desktop main process found it (desktop/src/main/service/command-link.ts). */
export type CommandLinkStatus = {
  readonly command: string
  /** "works" when it answers in the terminal; "own" when an install of the person's own answers instead. */
  readonly state: "works" | "own" | "not-yet" | "other" | "removed"
  /** Where our working link is, or where the person's own install answers. */
  readonly path?: string
  /** The file in the way, for "other". */
  readonly blocked?: string
  readonly onPath: boolean
  /** The line the person adds to their shell setup, when the folder is not on their PATH. */
  readonly line?: string
  /** What makes it work: Add It does "add"; the person adds "path" themselves. */
  readonly fix: "add" | "path" | "none"
}

export type FatalRendererErrorLog = {
  error: string
  url: string
  version?: string
  platform: PlatformName
  os?: DesktopOS
}

type PlatformBase = {
  requestMicrophone?(): Promise<boolean>
  /** One image of this OpenRho window's own contents, never the display or another app. */
  captureWindow?(): Promise<{ data: Uint8Array; mime: "image/png" }>

  /** Windows of this computer a talk may be shown, one at a time, picked by the person. */
  sharedWindows?: {
    /** Not `allowed`: the computer keeps other programs' windows from us until its owner says otherwise. */
    list(): Promise<{ allowed: boolean; windows: readonly { id: string; name: string; thumbnail: Uint8Array }[] }>
    capture(id: string): Promise<{ data: Uint8Array; mime: "image/jpeg"; name: string } | null>
    /** Opens the computer's page where that is allowed. */
    settings(): Promise<void>
  }
  setVoiceCallActive?(active: boolean): Promise<void>
  /** Reading replies aloud (desktop only) */
  voice?: VoicePlatform
  /** Speaking instead of typing (desktop only; phones have it in their own app) */
  dictation?: DictationPlatform
  /** "Hey Rho" on this computer: absent where the app cannot listen. */
  ear?: EarPlatform
  /** App version */
  version?: string

  /** Open a web or mail URL in the default system application */
  openExternal(url: string): void

  /** Open an authentication page, reporting whether the browser could be launched. */
  openBrowser?(url: string): Promise<boolean>

  /** Bring this window in front of the browser a sign-in just finished in (desktop only) */
  comeForward?(): Promise<void>

  /** Open a local path in a local app (desktop only) */
  openPath?(path: string, app?: string): Promise<void>

  /** Reveal a local path in the system file manager; false when the path does not exist (desktop only) */
  revealPath?(path: string): Promise<boolean>

  /** Restart the app  */
  restart(): Promise<void>

  /**
   * Send a system notification. `options.tag` names it so a later one with the same tag replaces it and
   * `dismissNotification` can take it back; `options.detail` is a second line saying what it is about;
   * `options.asks` says that work waits for an answer.
   * `options.inFront` shows it on the desktop also while the app is in front, as when the person asks to see one.
   */
  notify(
    title: string,
    description?: string,
    onClick?: () => void,
    options?: { tag?: string; detail?: string; asks?: boolean; inFront?: boolean },
  ): Promise<void>

  /** Take back the system notification sent with this tag, when it is still shown (desktop only) */
  dismissNotification?(tag: string): void

  /** Let a plugin show the notifications in the system's place, until the returned function runs (desktop only) */
  presentNotifications?(presenter: NoticePresenter): () => void

  /** Draw the user to a window in the background, as a flashing taskbar button on Windows (desktop only) */
  requestAttention?(): Promise<void>

  /** Open a native attachment picker and read selected files sequentially (desktop only) */
  openAttachmentPickerDialog?<Value>(
    opts: OpenAttachmentPickerOptions,
    onFile: (file: File) => Promise<Value>,
  ): Promise<void>

  /** Open a native file picker and return the selected paths without reading the files (desktop only) */
  openFilePathPickerDialog?(opts: OpenFilePathPickerOptions): Promise<string[] | null>

  /** Resolve the native source path for a desktop File. */
  getPathForFile?(file: File): string

  /**
   * Start a system drag of a local file, so it drops into other apps as the file itself (Windows desktop only).
   * Resolves once the drag ends; false when none started.
   */
  startFileDrag?(path: string): Promise<boolean>

  /**
   * Observe `openrho://` links opened with the app (desktop only). Links that arrived before the first listener
   * are delivered to it at once.
   */
  onDeepLinks?(listener: (urls: string[]) => void): () => void

  /** Observe native drag cancellation that does not reach the renderer event loop. */
  onDragCancel?(callback: () => void): () => void

  /** Observe the machine waking from sleep, when server event streams may be dead without knowing it (desktop only) */
  onSystemResume?(callback: () => void): () => void

  /** Open a native save file dialog and write content to the selected path (desktop only) */
  saveFile?(opts: SaveFilePickerOptions, content: string | Uint8Array): Promise<boolean>

  /** Storage mechanism, defaults to localStorage */
  storage?: (name?: string) => SyncStorage | AsyncStorage

  /** Prompt drafts, history, and their blobs. */
  draftStore?: DraftStore

  /** Fetch override */
  fetch?: typeof fetch

  /** Webview zoom level (desktop only) */
  webviewZoom?: Accessor<number>

  /** Saved interface zoom level; a pinch can move `webviewZoom` off it (desktop only) */
  zoomLevel?: Accessor<DesktopZoomLevel>

  /** Save an interface zoom level and apply it to every window (desktop only) */
  setZoomLevel?(level: DesktopZoomLevel): Promise<void>

  /** Whether the native desktop window is fullscreen */
  windowFullscreen?: Accessor<boolean>

  /** Move the native macOS traffic lights' top-left corner, in window points (desktop only) */
  setTrafficLightsPosition?(position: { x: number; y: number }): Promise<void>

  /** Get whether native pinch/Ctrl-scroll zoom gestures are enabled (desktop only) */
  getPinchZoomEnabled?(): Promise<boolean> | boolean

  /** Allow native pinch/Ctrl-scroll zoom gestures (desktop only) */
  setPinchZoomEnabled?(enabled: boolean): Promise<void> | void

  /** What another agent on this computer runs to reach OpenRho; nothing where the app has no fixed place (desktop only) */
  shareCommand?(): Promise<string | undefined>

  /** The command in the terminal (desktop only). Nothing where the app has no shared engine folder. */
  commandLinkStatus?(): Promise<CommandLinkStatus | null>

  /** Put the command in the terminal, or renew it (desktop only). */
  addCommandLink?(): Promise<CommandLinkStatus | null>

  /** Take the command out of the terminal, and keep it away (desktop only). */
  removeCommandLink?(): Promise<CommandLinkStatus | null>

  /** A thumb or words about one of our models, sent with this computer's RHOBEAR sign-in (desktop only) */
  modelFeedback?(feedback: {
    model: string
    thumb?: "up" | "down" | null
    kind?: "feedback"
    text?: string
  }): Promise<"sent" | "signed-out" | "failed">

  /** Get whether the native spellchecker underlines misspelled words (desktop only) */
  getSpellcheckEnabled?(): Promise<boolean>

  /** Turn the native spellchecker on or off (desktop only) */
  setSpellcheckEnabled?(enabled: boolean): Promise<void>

  /** Get whether mouse-wheel scrolling animates; read at launch (desktop on Linux only) */
  getSmoothScrollingEnabled?(): Promise<boolean>

  /** Save whether mouse-wheel scrolling animates; applies after a relaunch (desktop on Linux only) */
  setSmoothScrollingEnabled?(enabled: boolean): Promise<void>

  /** Get whether the background service keeps running after the app quits (desktop only) */
  getKeepServiceRunning?(): Promise<boolean>

  /** Keep the background service running after the app quits, or stop it on quit (desktop only) */
  setKeepServiceRunning?(enabled: boolean): Promise<void>

  /** Get whether the app keeps the computer awake while a chat or an automation is working (desktop only) */
  getKeepComputerAwake?(): Promise<boolean>

  /** Keep the computer awake while a chat or an automation is working, or let it sleep (desktop only) */
  setKeepComputerAwake?(enabled: boolean): Promise<void>

  /** Tell the desktop app whether a chat or an automation is working in this window, so it can hold the computer awake */
  setWorking?(working: boolean): void

  /**
   * Whether OpenRho stays when its windows close, so that the phone reaches this computer, and whether it starts with
   * the computer (desktop only). `ready` is absent until the person was asked, `startsWithComputer` where this
   * computer has no such thing.
   */
  getPhoneReady?(): Promise<{ readonly ready?: boolean; readonly startsWithComputer?: boolean }>

  setPhoneReady?(value: { ready: boolean; startsWithComputer: boolean }): Promise<void>

  /** Run a desktop-only menu action from the app chrome */
  runDesktopMenuAction?(action: DesktopMenuAction): Promise<void> | void

  /** Check if an editor app exists (desktop only) */
  checkAppExists?(appName: string): Promise<boolean>

  /** The slicers on this computer, with the printers set up in them (desktop only) */
  slicers?(): Promise<readonly Slicer[]>

  /** Keep a copy of a model in the person's prints folder and open it in one of these slicers (desktop only) */
  slice?(file: { readonly name: string; readonly bytes: Uint8Array }, slicer: string): Promise<void>

  /** Read image from clipboard (desktop only) */
  readClipboardImage?(): Promise<File | null>

  /** Write text to the native clipboard (desktop only) */
  writeClipboardText?(text: string): Promise<void>

  /** Export collected diagnostic logs (desktop only) */
  exportDebugLogs?(): Promise<string>

  /** Force focus styles on interactive elements through desktop devtools (desktop only) */
  setForceFocus?(enabled: boolean): Promise<void>

  /** Record a fatal renderer error in platform logs (desktop only) */
  recordFatalRendererError?(error: FatalRendererErrorLog): Promise<void>

  /** Whether this window is a dedicated popped-out Settings window. */
  settingsWindow?: boolean

  /** Open (or focus and navigate) Settings in a separate window. Returns true if opened. */
  openSettingsWindow?(url: string): Promise<boolean> | boolean

  /** GUI plugin bridge to the main-process plugin host (desktop only). */
  plugins?: Bridge
}

export type Platform = PlatformBase &
  (
    | { platform: "web"; os?: never; windowID?: never }
    | {
        platform: "desktop"
        os?: DesktopOS
        /** Stable platform window identity for window-scoped persistence */
        windowID: string
        openDirectoryPickerDialog(opts?: OpenDirectoryPickerOptions): Promise<PickerPaths>
      }
  )

export const { use: usePlatform, provider: PlatformProvider } = createSimpleContext({
  name: "Platform",
  init: (props: { value: Platform }) => {
    return props.value
  },
})
