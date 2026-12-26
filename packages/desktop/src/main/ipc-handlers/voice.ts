import { join } from "node:path"
import { app, powerMonitor, safeStorage } from "electron"
import { Effect } from "effect"
import { EarHeard, EarStateChanged } from "../../shared/ipc-rpc/events"
import { VoiceRpcs } from "../../shared/ipc-rpc"
import { emitIpcEvent } from "../ipc-events"
import { IpcPortHandoff } from "../ipc-transport"
import { scoped } from "../native/logging"
import { getLastFocusedWindow, getMainWindows, getRendererWindows } from "../windows"
import { raiseWindow, showWindow } from "../windows/focus"
import { engineUnavailableReason, startEngine } from "../voice/engine"
import { rhobearAccount } from "../voice/account"
import { createDictationService } from "../voice/dictation"
import { lockedNow, watchPower } from "../voice/ear"
import { createEarService } from "../voice/ear-service"
import { createLockWatch, LOCK_ASK_MS, loginctl, readSessionLocked } from "../voice/session-lock"
import { VoiceService } from "../voice/service"
import { createSpeaking } from "../voice/speaking"

const FETCH_AFTER_MS = 20_000

export const voiceHandlers = VoiceRpcs.toLayer(
  Effect.gen(function* () {
    // Made on first use: reading voice settings must cost nothing at startup.
    let service: VoiceService | undefined
    const handoff = yield* IpcPortHandoff
    const account = yield* Effect.promise(() => rhobearAccount().catch(() => undefined))

    const voice = () =>
      (service ??= new VoiceService({
        home: join(app.getPath("userData"), "voice"),
        packed: app.isPackaged ? join(process.resourcesPath, "voice") : undefined,
        engine: () => startEngine("voice"),
        unavailable: engineUnavailableReason,
        account,
        secrets: {
          available: () => safeStorage.isEncryptionAvailable(),
          encrypt: (value) => safeStorage.encryptString(value),
          decrypt: (value) => safeStorage.decryptString(value),
        },
      }))

    let earService: ReturnType<typeof createEarService> | undefined

    const ear = () =>
      (earService ??= createEarService({
        dir: join(app.getPath("userData"), "voice", "ear"),
        engine: () => startEngine("ear"),
        unavailable: engineUnavailableReason,
        onHeard: () => {
          // A settings window shows the ear but has no chat to open a talk in.
          const last = getLastFocusedWindow()
          const win = last && getMainWindows().includes(last) ? last : getMainWindows()[0]

          if (!win) return
          showWindow(win)
          raiseWindow(win, app)
          emitIpcEvent(win.webContents, new EarHeard())
        },
        onChange: (state) => {
          for (const win of getRendererWindows()) emitIpcEvent(win.webContents, new EarStateChanged({ state }))
        },
      }))

    let listener: ReturnType<typeof createDictationService> | undefined

    const dictation = () =>
      (listener ??= createDictationService({
        home: join(app.getPath("userData"), "voice"),
        engine: () => startEngine("dictation"),
        turnEngine: () => startEngine("turn"),
        unavailable: engineUnavailableReason,
        hosted: { ready: () => voice().listenReady(), route: () => voice().listenRoute() },
        onActive: (active, window) => ear().setDictating(active, window),
      }))

    const reply = <T>(run: () => T | Promise<T>) =>
      Effect.promise(async () => {
        try {
          return { state: await run() }
        } catch (error) {
          return { error: error instanceof Error ? error.message : String(error) }
        }
      })

    const runFork = Effect.runForkWith(yield* Effect.context<never>())

    const speaking = createSpeaking({ make: voice, current: () => service }, (line, data) =>
      runFork(scoped("main", Effect.logInfo(line, data))),
    )

    // The app may start while the computer is already locked; the events only say what happens next.
    if (lockedNow(powerMonitor)) ear().setLocked(true)

    const stopPower = watchPower(powerMonitor, {
      setLocked: (locked) => ear().setLocked(locked),
      setAsleep: (asleep) => ear().setAsleep(asleep),
    })

    // On Linux Electron reports neither lock nor unlock, and its idle state never says "locked": the session is asked
    // while the ear is on, so the microphone and the model close with the screen.
    if (process.platform === "linux") {
      const check = createLockWatch(
        () => readSessionLocked(loginctl, process.env.XDG_SESSION_ID),
        (next) => ear().setLocked(next),
      )

      const timer = setInterval(() => {
        if (earService?.state().enabled) void check()
      }, LOCK_ASK_MS)

      yield* Effect.addFinalizer(() => Effect.sync(() => clearInterval(timer)))
    }

    // A window that goes away mid-talk, mid-dictation or mid-reading holds nothing: its connection ending lets go.
    const stopHolds = handoff.onDisconnect((client) => earService?.forget(client))

    yield* Effect.addFinalizer(() => Effect.sync(stopHolds))

    yield* Effect.addFinalizer(() => Effect.promise(async () => service?.close()))
    yield* Effect.addFinalizer(() => Effect.sync(() => listener?.close()))
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        stopPower()
        earService?.close()
      }),
    )

    if (app.isPackaged) {
      // Once the window is up and the first chat has loaded, so it takes nothing from the start.
      const first = setTimeout(() => void dictation().keepReady(), FETCH_AFTER_MS)
      yield* Effect.addFinalizer(() => Effect.sync(() => clearTimeout(first)))
    }

    return VoiceRpcs.of({
      VoiceState: () => reply(() => voice().state()),
      VoiceChoose: ({ change }) =>
        // SAFETY: The typed desktop platform sends this shape, and VoiceService validates its fields before use.
        reply(() => voice().choose(change as Parameters<VoiceService["choose"]>[0])),
      VoiceSaveKey: ({ id, value }) => reply(() => voice().saveKey(id, value)),
      VoiceSpeakStart: ({ text, voice }) => Effect.sync(() => speaking.start(text, voice)),
      VoiceSpeakNext: ({ id }) => Effect.promise(() => speaking.next(id)),
      VoiceStop: () => Effect.sync(speaking.stop),
      DictationState: () => Effect.sync(() => dictation().state()),
      DictationChoose: ({ source }) => Effect.sync(() => dictation().choose(source)),
      DictationDownload: () => Effect.promise(() => dictation().download()),
      DictationCancelDownload: () => Effect.sync(() => dictation().cancelDownload()),
      DictationStart: ({ settings }, context) => Effect.sync(() => dictation().start(settings, context.client.id)),
      DictationHear: ({ id, samples }) => Effect.sync(() => dictation().hear(id, samples)),
      DictationFinish: ({ id }) => Effect.sync(() => dictation().finish(id)),
      DictationCancel: ({ id }) => Effect.sync(() => dictation().cancel(id)),
      DictationNext: ({ id }) => Effect.promise(async () => ({ event: await dictation().next(id) })),
      EarState: () => Effect.sync(() => ear().state()),
      EarSetEnabled: ({ enabled }) => reply(() => ear().setEnabled(enabled)),
      EarSetTalking: ({ active }, context) => Effect.sync(() => ear().setTalking(active, context.client.id)),
      EarSetReading: ({ active }, context) => Effect.sync(() => ear().setReading(active, context.client.id)),
      EarHear: ({ samples }) => Effect.sync(() => ear().hear(samples)),
      EarFail: ({ reason }) => reply(() => ear().fail(reason)),
    })
  }),
)
