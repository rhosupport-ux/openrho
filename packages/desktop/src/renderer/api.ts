import type { DictationEvent, DictationState } from "@openrho/app/dictation-platform"
import type { EarReply, EarState } from "@openrho/app/ear-platform"
import type { VoiceChunk, VoiceReply } from "@openrho/app/voice-platform"
import type { ElectronAPI } from "./api-types"
import { cancellable, invoke, listen, send } from "./ipc-client"

type Mutable<Value> =
  Value extends ReadonlyArray<unknown>
    ? { -readonly [Key in keyof Value]: Mutable<Value[Key]> }
    : Value extends object
      ? { -readonly [Key in keyof Value]: Mutable<Value[Key]> }
      : Value

// SAFETY: IPC replies are fresh structured clones owned by the caller, so dropping the schema's readonly markers
// cannot alias shared state.
const mutable = <Value>(value: Value) => value as Mutable<Value>

// SAFETY: IPC bytes arrive in a structured-cloned Uint8Array over an ordinary ArrayBuffer, never a
// SharedArrayBuffer, so slicing its buffer yields an ArrayBuffer.
const toArrayBuffer = (value: Uint8Array) =>
  value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer

export const api: ElectronAPI = {
  awaitInitialization: () => invoke("AppAwaitInitialization"),
  reconnectService: (signal) => cancellable("AppReconnectService", undefined, signal),
  onSidecarChanged: (cb) => listen("SidecarChanged", (event) => cb({ url: event.url })),
  onSystemResumed: (cb) => listen("SystemResumed", () => cb()),
  takeDeepLinks: () => invoke("AppTakeDeepLinks").then(mutable),
  isFirstLaunchOnboardingPending: () => invoke("AppIsFirstLaunchOnboardingPending"),
  finishFirstLaunchOnboarding: (createDefaultProject) =>
    invoke("AppFinishFirstLaunchOnboarding", { createDefaultProject }),
  checkAppExists: (appName) => invoke("AppCheckAppExists", { appName }),
  resolveAppPath: (appName) => invoke("AppResolveAppPath", { appName }),
  slicers: () => invoke("AppSlicers"),
  // The bytes move to the other side, so it gets its own.
  slice: (file, slicer) => invoke("AppSlice", { name: file.name, bytes: file.bytes.slice(), slicer }),
  getStorageSnapshot: () => window.electron.storageSnapshot,
  storeItems: (name) => invoke("StorageItems", { name }).then(mutable),
  storeUpdate: (name, insert, remove) => invoke("StorageUpdate", { name, insert, remove }),
  storeClear: (name) => invoke("StorageClear", { name }),
  onStoreChanged: (cb) =>
    listen("StorageChanged", (event) => cb(event.name, mutable(event.insert), mutable(event.remove), event.revision)),
  draftGet: (key) => invoke("DraftsGet", { key }),
  draftSet: (key, value, strict) => invoke("DraftsSet", { key, value, strict }).then(mutable),
  draftDelete: (key) => invoke("DraftsDelete", { key }),
  draftBlobPut: (data) => invoke("DraftsPutBlob", { data: new Uint8Array(data) }),
  draftBlobGet: (id) => invoke("DraftsGetBlob", { id }).then((data) => (data ? toArrayBuffer(data) : null)),

  getWindowID: () => window.electron.windowID,
  getWindowBootstrap: () => window.electron.bootstrap,
  themeReady: () => invoke("WindowThemeReady"),
  onMenuCommand: (cb) => listen("MenuCommandTriggered", (event) => cb(event.id, event.accelerator)),
  onDeepLink: (cb) => listen("DeepLinkReceived", () => cb()),

  openDirectoryPicker: (opts) => invoke("FilesOpenDirectoryPicker", { options: opts }).then(mutable),
  openFilePicker: (opts) => invoke("FilesOpenFilePicker", { options: opts }).then(mutable),
  readPickedFile: (token, path) => invoke("FilesReadPickedFile", { token, path }).then(toArrayBuffer),
  releasePickedFiles: (token) => invoke("FilesReleasePickedFiles", { token }),
  getPathForFile: (file) => window.electron.getPathForFile(file),
  saveFile: (opts, content) => invoke("FilesSaveFile", { options: opts, content }),
  openExternal: (url) => send("FilesOpenExternal", { url }),
  openBrowser: (url) => invoke("FilesOpenBrowser", { url }),
  openPath: (path, app) => invoke("FilesOpenPath", { path, application: app }).then((value) => value ?? undefined),
  revealPath: (path) => invoke("FilesRevealPath", { path }),
  startFileDrag: (path) => invoke("FilesStartDrag", { path }),
  readClipboardImage: () =>
    invoke("FilesReadClipboardImage").then((image) =>
      image ? { ...image, buffer: toArrayBuffer(image.buffer) } : null,
    ),
  writeClipboardText: (text) => invoke("FilesWriteClipboardText", { text }),
  getWindowFocused: () => invoke("WindowGetFocused"),
  captureWindow: () => invoke("WindowCapture"),
  shareableWindows: () => invoke("WindowShareable"),
  captureSharedWindow: (id) => invoke("WindowShareCapture", { id }),
  openScreenSettings: () => invoke("WindowShareSettings"),
  requestAttention: () => invoke("WindowRequestAttention"),
  requestMicrophone: () => invoke("WindowRequestMicrophone"),
  setVoiceCallActive: (active) => invoke("WindowSetVoiceCallActive", { active }),
  // SAFETY: main answers with the VoiceReply shape; the contract carries its state untyped.
  voice: {
    state: () => invoke("VoiceState").then((reply) => mutable(reply) as VoiceReply),
    choose: (change) => invoke("VoiceChoose", { change }).then((reply) => mutable(reply) as VoiceReply),
    saveKey: (id, value) => invoke("VoiceSaveKey", { id, value }).then((reply) => mutable(reply) as VoiceReply),
    speakStart: (text, voice) => invoke("VoiceSpeakStart", { text, voice }),
    speakNext: (id) => invoke("VoiceSpeakNext", { id }).then((chunk) => mutable(chunk) as VoiceChunk),
    stop: () => invoke("VoiceStop"),
  },
  // SAFETY: main answers with these shapes; the contract carries them untyped.
  dictation: {
    state: () => invoke("DictationState").then((state) => mutable(state) as DictationState),
    choose: (source) => invoke("DictationChoose", { source }).then((state) => mutable(state) as DictationState),
    download: () => invoke("DictationDownload"),
    cancelDownload: () => invoke("DictationCancelDownload"),
    start: (settings) => invoke("DictationStart", { settings }),
    hear: (id, samples) => invoke("DictationHear", { id, samples }),
    finish: (id) => invoke("DictationFinish", { id }),
    cancel: (id) => invoke("DictationCancel", { id }),
    next: (id) => invoke("DictationNext", { id }).then((reply) => mutable(reply.event) as DictationEvent | undefined),
  },
  // SAFETY: main answers with these shapes; the contract carries them untyped.
  ear: {
    state: () => invoke("EarState").then((state) => mutable(state) as EarState),
    setEnabled: (enabled) => invoke("EarSetEnabled", { enabled }).then((reply) => mutable(reply) as EarReply),
    setTalking: (active) => invoke("EarSetTalking", { active }),
    setReading: (active) => invoke("EarSetReading", { active }),
    hear: (samples) => invoke("EarHear", { samples }),
    fail: (reason) => invoke("EarFail", { reason }).then((reply) => mutable(reply) as EarReply),
    onState: (listener) => listen("EarStateChanged", (event) => listener(mutable(event.state) as EarState)),
    onHeard: (listener) => listen("EarHeard", () => listener()),
  },
  getWindowFullscreen: () => invoke("WindowGetFullscreen"),
  onWindowFullscreenChanged: (cb) => listen("WindowFullscreenChanged", (event) => cb(event.fullscreen)),
  setWindowFocus: () => invoke("WindowSetFocus"),
  showWindow: () => invoke("WindowShow"),
  showToast: (toast) => invoke("WindowShowToast", toast),
  dismissToast: (tag) => invoke("WindowDismissToast", { tag }),
  onToastActivated: (cb) => listen("ToastActivated", (event) => cb(event.tag)),
  openSettingsWindow: (url) => invoke("WindowOpenSettings", { url }),
  onWindowNavigate: (cb) => listen("WindowNavigate", (event) => cb(event.url)),
  relaunch: () => send("AppRelaunch"),
  getZoomFactor: () => invoke("WindowGetZoomFactor"),
  setZoomFactor: (factor) => invoke("WindowSetZoomFactor", { factor }),
  getPinchZoomEnabled: () => invoke("WindowGetPinchZoomEnabled"),
  setPinchZoomEnabled: (enabled) => invoke("WindowSetPinchZoomEnabled", { enabled }),
  onPinchZoomEnabledChanged: (cb) => listen("WindowPinchZoomChanged", (event) => cb(event.enabled)),
  getZoomLevel: () => invoke("WindowGetZoomLevel"),
  setZoomLevel: (level) => invoke("WindowSetZoomLevel", { level }),
  onZoomChanged: (cb) => listen("WindowZoomChanged", (event) => cb({ factor: event.factor, level: event.level })),
  setTitlebar: (theme) => invoke("WindowSetTitlebar", { theme }),
  setTrafficLightsPosition: (position) => invoke("WindowSetTrafficLightsPosition", position),
  setTaskbarBadge: (count, description) => invoke("WindowSetTaskbarBadge", { count, description }),
  setTaskbarProgress: (mode) => invoke("WindowSetTaskbarProgress", { mode }),
  runDesktopMenuAction: (action) => invoke("MenuRunAction", { action }),
  setBackgroundColor: (color) => invoke("AppSetBackgroundColor", { color }),
  exportDebugLogs: () => invoke("AppExportDebugLogs"),
  setForceFocus: (enabled) => invoke("AppSetForceFocus", { enabled }),
  shareCommand: () => invoke("AppShareCommand"),
  commandLinkStatus: () => invoke("AppCommandLinkStatus"),
  addCommandLink: () => invoke("AppAddCommandLink"),
  removeCommandLink: () => invoke("AppRemoveCommandLink"),
  modelFeedback: (feedback) => invoke("AppModelFeedback", feedback),
  getSpellcheckEnabled: () => invoke("AppGetSpellcheckEnabled"),
  setSpellcheckEnabled: (enabled) => invoke("AppSetSpellcheckEnabled", { enabled }),
  getSmoothScrollingEnabled: () => invoke("AppGetSmoothScrollingEnabled"),
  setSmoothScrollingEnabled: (enabled) => invoke("AppSetSmoothScrollingEnabled", { enabled }),
  getKeepServiceRunning: () => invoke("AppGetKeepServiceRunning"),
  setKeepServiceRunning: (enabled) => invoke("AppSetKeepServiceRunning", { enabled }),
  getKeepComputerAwake: () => invoke("AppGetKeepComputerAwake"),
  setKeepComputerAwake: (enabled) => invoke("AppSetKeepComputerAwake", { enabled }),
  setWorking: (working) => invoke("WindowSetWorking", { working }),
  getPhoneReady: () => invoke("AppGetPhoneReady"),
  setPhoneReady: (value) => invoke("AppSetPhoneReady", value),
  recordFatalRendererError: (error) => invoke("AppRecordFatalRendererError", { error }),
  setNativeTranslations: (bundle) => invoke("AppSetNativeTranslations", { value: bundle }),
}
