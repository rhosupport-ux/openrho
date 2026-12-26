import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Transferable } from "effect/workers"

const ServerReadyData = Schema.Struct({
  url: Schema.String,
})

export const AppAwaitInitialization = Rpc.make("AppAwaitInitialization", { success: ServerReadyData })

export const AppReconnectService = Rpc.make("AppReconnectService", { success: ServerReadyData })

// The waiting deep links, if this renderer is the first to take them. Renderers take once on startup and again on each
// DeepLinkReceived.
export const AppTakeDeepLinks = Rpc.make("AppTakeDeepLinks", { success: Schema.Array(Schema.String) })

export const AppIsFirstLaunchOnboardingPending = Rpc.make("AppIsFirstLaunchOnboardingPending", {
  success: Schema.Boolean,
})

export const AppFinishFirstLaunchOnboarding = Rpc.make("AppFinishFirstLaunchOnboarding", {
  payload: { createDefaultProject: Schema.Boolean },
  success: Schema.NullOr(Schema.String),
})

export const AppCheckAppExists = Rpc.make("AppCheckAppExists", {
  payload: { appName: Schema.String },
  success: Schema.Boolean,
})

export const AppResolveAppPath = Rpc.make("AppResolveAppPath", {
  payload: { appName: Schema.String },
  success: Schema.NullOr(Schema.String),
})

const Slicer = Schema.Struct({
  name: Schema.String,
  printers: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      model: Schema.String,
      nozzle: Schema.String,
      process: Schema.String,
      filament: Schema.String,
      middle: Schema.Tuple([Schema.Number, Schema.Number]),
    }),
  ),
  chosen: Schema.optional(Schema.String),
})

export const AppSlicers = Rpc.make("AppSlicers", { success: Schema.Array(Slicer) })

export const AppSlice = Rpc.make("AppSlice", {
  payload: { name: Schema.String, bytes: Transferable.Uint8Array, slicer: Schema.String },
})

export const AppSetBackgroundColor = Rpc.make("AppSetBackgroundColor", {
  payload: { color: Schema.String },
})

export const AppExportDebugLogs = Rpc.make("AppExportDebugLogs", { success: Schema.String })

export const AppSetForceFocus = Rpc.make("AppSetForceFocus", {
  payload: { enabled: Schema.Boolean },
})

export const AppRecordFatalRendererError = Rpc.make("AppRecordFatalRendererError", {
  payload: {
    error: Schema.Struct({
      error: Schema.String,
      url: Schema.String,
      version: Schema.optionalKey(Schema.String),
      platform: Schema.String,
      os: Schema.optionalKey(Schema.String),
    }),
  },
})

/** What another agent runs to reach OpenRho; nothing where the app has no fixed place on the computer. */
export const AppShareCommand = Rpc.make("AppShareCommand", { success: Schema.UndefinedOr(Schema.String) })

export const AppModelFeedback = Rpc.make("AppModelFeedback", {
  payload: {
    model: Schema.String,
    thumb: Schema.optional(Schema.NullOr(Schema.Literals(["up", "down"]))),
    kind: Schema.optional(Schema.Literal("feedback")),
    text: Schema.optional(Schema.String),
  },
  success: Schema.Literals(["sent", "signed-out", "failed"]),
})

export const AppGetSpellcheckEnabled = Rpc.make("AppGetSpellcheckEnabled", { success: Schema.Boolean })

export const AppSetSpellcheckEnabled = Rpc.make("AppSetSpellcheckEnabled", {
  payload: { enabled: Schema.Boolean },
})

export const AppGetSmoothScrollingEnabled = Rpc.make("AppGetSmoothScrollingEnabled", { success: Schema.Boolean })

export const AppSetSmoothScrollingEnabled = Rpc.make("AppSetSmoothScrollingEnabled", {
  payload: { enabled: Schema.Boolean },
})

export const AppGetKeepServiceRunning = Rpc.make("AppGetKeepServiceRunning", { success: Schema.Boolean })

export const AppSetKeepServiceRunning = Rpc.make("AppSetKeepServiceRunning", {
  payload: { enabled: Schema.Boolean },
})

export const AppGetKeepComputerAwake = Rpc.make("AppGetKeepComputerAwake", { success: Schema.Boolean })

export const AppSetKeepComputerAwake = Rpc.make("AppSetKeepComputerAwake", {
  payload: { enabled: Schema.Boolean },
})

/** `ready` is absent until the person was asked; `startsWithComputer` is absent where it cannot be offered. */
export const AppGetPhoneReady = Rpc.make("AppGetPhoneReady", {
  success: Schema.Struct({
    ready: Schema.optional(Schema.Boolean),
    startsWithComputer: Schema.optional(Schema.Boolean),
  }),
})

export const AppSetPhoneReady = Rpc.make("AppSetPhoneReady", {
  payload: { ready: Schema.Boolean, startsWithComputer: Schema.Boolean },
})

export const AppSetNativeTranslations = Rpc.make("AppSetNativeTranslations", {
  payload: { value: Schema.Unknown },
})

export const AppRelaunch = Rpc.make("AppRelaunch")

export const AppRpcs = RpcGroup.make(
  AppAwaitInitialization,
  AppReconnectService,
  AppTakeDeepLinks,
  AppIsFirstLaunchOnboardingPending,
  AppFinishFirstLaunchOnboarding,
  AppCheckAppExists,
  AppResolveAppPath,
  AppSlicers,
  AppSlice,
  AppSetBackgroundColor,
  AppExportDebugLogs,
  AppSetForceFocus,
  AppShareCommand,
  AppModelFeedback,
  AppGetSpellcheckEnabled,
  AppSetSpellcheckEnabled,
  AppGetSmoothScrollingEnabled,
  AppSetSmoothScrollingEnabled,
  AppGetKeepServiceRunning,
  AppSetKeepServiceRunning,
  AppGetKeepComputerAwake,
  AppSetKeepComputerAwake,
  AppGetPhoneReady,
  AppSetPhoneReady,
  AppRecordFatalRendererError,
  AppSetNativeTranslations,
  AppRelaunch,
)
