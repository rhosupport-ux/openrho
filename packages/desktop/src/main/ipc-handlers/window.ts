import { app, BrowserWindow, desktopCapturer, shell, systemPreferences } from "electron"
import { Effect } from "effect"
import { WindowRpcs } from "../../shared/ipc-rpc"
import { IpcPortHandoff } from "../ipc-transport"
import { ApplicationLifecycle } from "../lifecycle"
import { Toasts } from "../notifications"
import { forgetWindowWorking, setWindowWorking } from "../power/keep-awake"
import {
  getPinchZoomEnabled,
  setPinchZoomEnabled,
  setTaskbarBadge,
  setTaskbarProgress,
  setTitlebar,
  setTrafficLightsPosition,
  setWindowThemeReady,
  setZoomLevel,
  updateTitlebar,
} from "../windows"
import { storedZoomLevel } from "../windows/defaults"
import { requestAttention } from "../windows/attention"
import { raiseWindow, showWindow } from "../windows/focus"
import { sender } from "./context"
import { captureOpenRhoWindow, captureSharedWindow, shareableWindows } from "../windows/capture"

/** The windows whose close releases their work report, so a closed window cannot keep the computer awake. */
const watched = new WeakSet<Electron.WebContents>()

export const windowHandlers = WindowRpcs.toLayer(
  Effect.gen(function* () {
    const handoff = yield* IpcPortHandoff
    const lifecycle = yield* ApplicationLifecycle.Service

    return WindowRpcs.of({
      WindowRequestAttention: (_args, context) =>
        Effect.promise(() => requestAttention(BrowserWindow.fromWebContents(sender(handoff, context)))),
      WindowRequestMicrophone: () =>
        Effect.promise(() =>
          process.platform === "darwin" ? systemPreferences.askForMediaAccess("microphone") : Promise.resolve(true),
        ),
      WindowSetVoiceCallActive: ({ active }, context) =>
        Effect.sync(() => {
          sender(handoff, context).setBackgroundThrottling(!active)
        }),
      WindowThemeReady: (_args, context) =>
        Effect.sync(() => {
          const win = BrowserWindow.fromWebContents(sender(handoff, context))

          if (!win) throw new Error("Window not found")
          setWindowThemeReady(win)
        }),
      WindowGetFocused: (_args, context) =>
        Effect.sync(() => BrowserWindow.fromWebContents(sender(handoff, context))?.isFocused() ?? false),
      WindowCapture: (_args, context) =>
        Effect.promise(() => captureOpenRhoWindow(sender(handoff, context))).pipe(
          Effect.map((image) => {
            if (!image) throw new Error("OpenRho window is not available")

            return image
          }),
        ),
      WindowShareable: () =>
        Effect.promise(() =>
          shareableWindows(
            desktopCapturer,
            // Only macOS keeps this permission.
            process.platform === "darwin" ? systemPreferences.getMediaAccessStatus("screen") : "granted",
            BrowserWindow.getAllWindows().map((window) => window.getMediaSourceId()),
          ),
        ),
      WindowShareSettings: () =>
        Effect.promise(() =>
          shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"),
        ),
      WindowShareCapture: ({ id }) => Effect.promise(() => captureSharedWindow(desktopCapturer, id)),
      WindowGetFullscreen: (_args, context) =>
        Effect.sync(() => BrowserWindow.fromWebContents(sender(handoff, context))?.isFullScreen() ?? false),
      WindowSetFocus: (_args, context) =>
        Effect.sync(() => raiseWindow(BrowserWindow.fromWebContents(sender(handoff, context)), app)),
      WindowShow: (_args, context) =>
        Effect.sync(() => showWindow(BrowserWindow.fromWebContents(sender(handoff, context)))),
      WindowOpenSettings: ({ url }) =>
        Effect.sync(() => {
          lifecycle.openSettingsWindow(url)

          return true
        }),
      WindowGetZoomFactor: (_args, context) => Effect.sync(() => sender(handoff, context).getZoomFactor()),
      WindowSetZoomFactor: ({ factor }, context) =>
        Effect.sync(() => {
          const contents = sender(handoff, context)
          contents.setZoomFactor(factor)
          const win = BrowserWindow.fromWebContents(contents)

          if (win) updateTitlebar(win)
        }),
      WindowGetZoomLevel: () => Effect.sync(storedZoomLevel),
      WindowSetZoomLevel: ({ level }) => Effect.sync(() => setZoomLevel(level)),
      WindowGetPinchZoomEnabled: () => Effect.sync(getPinchZoomEnabled),
      WindowSetPinchZoomEnabled: ({ enabled }) => Effect.sync(() => setPinchZoomEnabled(enabled)),
      WindowSetTitlebar: ({ theme }, context) =>
        Effect.sync(() => {
          const win = BrowserWindow.fromWebContents(sender(handoff, context))

          if (win) setTitlebar(win, theme)
        }),
      WindowSetTrafficLightsPosition: (position, context) =>
        Effect.sync(() => {
          const win = BrowserWindow.fromWebContents(sender(handoff, context))

          if (win) setTrafficLightsPosition(win, position)
        }),
      WindowSetTaskbarBadge: ({ count, description }, context) =>
        Effect.sync(() => {
          const win = BrowserWindow.fromWebContents(sender(handoff, context))

          if (win) setTaskbarBadge(win, count, description)
        }),
      WindowSetTaskbarProgress: ({ mode }, context) =>
        Effect.sync(() => {
          const win = BrowserWindow.fromWebContents(sender(handoff, context))

          if (win) setTaskbarProgress(win, mode)
        }),
      WindowSetWorking: ({ working }, context) =>
        Effect.sync(() => {
          const contents = sender(handoff, context)
          const id = contents.id

          if (!watched.has(contents)) {
            watched.add(contents)
            contents.once("destroyed", () => forgetWindowWorking(id))
          }

          setWindowWorking(id, working)
        }),
      WindowShowToast: ({ tag, ...input }, context) =>
        Effect.sync(() => Toasts.show(sender(handoff, context), tag, input)),
      WindowDismissToast: ({ tag }) => Effect.sync(() => Toasts.dismiss(tag)),
    })
  }),
)
