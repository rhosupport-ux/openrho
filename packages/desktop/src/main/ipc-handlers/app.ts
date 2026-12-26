import { homedir } from "node:os"
import path from "node:path"
import { app, BrowserWindow } from "electron"
import { parseDesktopNativeBundle } from "@openrho/app/i18n/desktop-native"
import { Effect } from "effect"
import { AppRpcs } from "../../shared/ipc-rpc"
import { checkAppExists, resolveAppPath } from "../files/apps"
import { findSlicers, openInSlicer, type Computer } from "../files/slicers"
import { setForceFocus } from "../native/debug"
import { DesktopLogging, scoped } from "../native/logging"
import { getSmoothScrollingEnabled, setSmoothScrollingEnabled } from "../native/smooth-scrolling"
import { getSpellcheckEnabled, setSpellcheckEnabled } from "../native/spellcheck"
import { setNativeTranslations } from "../native/translations"
import { IpcPortHandoff } from "../ipc-transport"
import { ApplicationLifecycle } from "../lifecycle"
import { finishFirstLaunchOnboarding, isFirstLaunchOnboardingPending } from "../lifecycle/onboarding"
import { getKeepComputerAwake, setKeepComputerAwake } from "../power/keep-awake"
import { BackgroundService } from "../service/background-service"
import { getKeepServiceRunning, setKeepServiceRunning } from "../service/keep-running"
import {
  canStartWithComputer,
  getReadyForPhone,
  getStartsWithComputer,
  setReadyForPhone,
  setStartsWithComputer,
} from "../service/phone"
import { modelFeedback } from "../model-feedback"
import { shareCommand } from "../service/share-command"
import { SidecarCredentials } from "../service/sidecar-credentials"
import { getWindowID, setBackgroundColor } from "../windows"
import { sender } from "./context"

export const appHandlers = AppRpcs.toLayer(
  Effect.gen(function* () {
    const handoff = yield* IpcPortHandoff
    const lifecycle = yield* ApplicationLifecycle.Service
    const background = yield* BackgroundService.Service
    const logging = yield* DesktopLogging.Service

    return AppRpcs.of({
      AppAwaitInitialization: () => background.connection.pipe(Effect.map(SidecarCredentials.ready)),
      AppReconnectService: () => background.reconnect.pipe(Effect.map(SidecarCredentials.ready)),
      AppTakeDeepLinks: (_request, context) =>
        Effect.sync(() => {
          const contents = sender(handoff, context)
          const win = BrowserWindow.fromWebContents(contents)

          // Only an app window's own renderer receives deep links, not one embedded in it.
          if (!win || win.webContents !== contents || !getWindowID(win)) return []

          return lifecycle.deepLinks.take()
        }),
      AppIsFirstLaunchOnboardingPending: isFirstLaunchOnboardingPending,
      AppFinishFirstLaunchOnboarding: ({ createDefaultProject }) =>
        finishFirstLaunchOnboarding(createDefaultProject).pipe(Effect.orDie),
      AppCheckAppExists: ({ appName }) => checkAppExists(appName).pipe(Effect.orDie),
      AppResolveAppPath: ({ appName }) => resolveAppPath(appName).pipe(Effect.orDie),
      AppSlicers: () => promise(() => findSlicers(here())),
      AppSlice: ({ name, bytes, slicer }) =>
        promise(() =>
          openInSlicer({ name, bytes }, slicer, path.join(app.getPath("documents"), "OpenRho Prints"), here()),
        ),
      AppSetBackgroundColor: ({ color }) => Effect.sync(() => setBackgroundColor(color)),
      AppShareCommand: () => Effect.sync(shareCommand),
      AppModelFeedback: (feedback) => Effect.promise(() => modelFeedback(feedback).catch(() => "failed" as const)),
      AppGetSpellcheckEnabled: () => Effect.sync(getSpellcheckEnabled),
      AppSetSpellcheckEnabled: ({ enabled }) => Effect.sync(() => setSpellcheckEnabled(enabled)),
      AppGetSmoothScrollingEnabled: () => Effect.sync(getSmoothScrollingEnabled),
      AppSetSmoothScrollingEnabled: ({ enabled }) => Effect.sync(() => setSmoothScrollingEnabled(enabled)),
      AppGetKeepServiceRunning: () => Effect.sync(getKeepServiceRunning),
      AppSetKeepServiceRunning: ({ enabled }) => Effect.sync(() => setKeepServiceRunning(enabled)),
      AppGetKeepComputerAwake: () => Effect.sync(getKeepComputerAwake),
      AppSetKeepComputerAwake: ({ enabled }) => Effect.sync(() => setKeepComputerAwake(enabled)),
      AppGetPhoneReady: () =>
        Effect.sync(() => ({
          ready: getReadyForPhone(),
          startsWithComputer: canStartWithComputer() ? getStartsWithComputer() : undefined,
        })),
      AppSetPhoneReady: ({ ready, startsWithComputer }) =>
        Effect.sync(() => {
          setReadyForPhone(ready)
          // Started by itself it only waits for the phone, so without that there is nothing to start for.
          setStartsWithComputer(ready && startsWithComputer)
          lifecycle.updateTray()
        }),
      AppExportDebugLogs: () => logging.exportDebug,
      AppSetForceFocus: ({ enabled }, context) => promise(() => setForceFocus(sender(handoff, context), enabled)),
      AppRecordFatalRendererError: ({ error }) =>
        scoped("renderer", Effect.logError("fatal renderer error", { ...error })),
      AppSetNativeTranslations: ({ value }, context) =>
        Effect.sync(() => {
          const contents = sender(handoff, context)
          const win = BrowserWindow.fromWebContents(contents)

          if (!win || win.isDestroyed() || win.webContents !== contents) {
            throw new Error("Invalid native translation sender")
          }

          const bundle = parseDesktopNativeBundle(value)

          if (!bundle) throw new Error("Invalid native translation bundle")

          // An installed menu rebuilds through the translation listener in `ipc.ts`.
          setNativeTranslations(bundle)
        }),
      AppRelaunch: () => Effect.sync(lifecycle.relaunch),
    })
  }),
)

const here = (): Computer => ({ platform: process.platform, home: homedir(), env: process.env })

function promise<A>(evaluate: () => A | Promise<A>) {
  return Effect.tryPromise(async () => evaluate()).pipe(Effect.orDie)
}
