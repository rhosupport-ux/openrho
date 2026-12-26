import { desktopZoomLevels } from "@openrho/app/desktop-menu"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Transferable } from "effect/workers"

export const WindowThemeReady = Rpc.make("WindowThemeReady")

export const WindowRequestMicrophone = Rpc.make("WindowRequestMicrophone", { success: Schema.Boolean })

export const WindowSetVoiceCallActive = Rpc.make("WindowSetVoiceCallActive", { payload: { active: Schema.Boolean } })

export const WindowGetFocused = Rpc.make("WindowGetFocused", { success: Schema.Boolean })

export const WindowCapture = Rpc.make("WindowCapture", {
  success: Schema.Struct({ data: Transferable.Uint8Array, mime: Schema.Literal("image/png") }),
})

export const WindowShareable = Rpc.make("WindowShareable", {
  success: Schema.Struct({
    allowed: Schema.Boolean,
    windows: Schema.Array(
      Schema.Struct({ id: Schema.String, name: Schema.String, thumbnail: Transferable.Uint8Array }),
    ),
  }),
})

export const WindowShareCapture = Rpc.make("WindowShareCapture", {
  payload: { id: Schema.String },
  success: Schema.NullOr(
    Schema.Struct({ data: Transferable.Uint8Array, mime: Schema.Literal("image/jpeg"), name: Schema.String }),
  ),
})

export const WindowShareSettings = Rpc.make("WindowShareSettings")

export const WindowGetFullscreen = Rpc.make("WindowGetFullscreen", { success: Schema.Boolean })

export const WindowSetFocus = Rpc.make("WindowSetFocus")

export const WindowShow = Rpc.make("WindowShow")

export const WindowOpenSettings = Rpc.make("WindowOpenSettings", {
  payload: { url: Schema.String },
  success: Schema.Boolean,
})

export const WindowGetZoomFactor = Rpc.make("WindowGetZoomFactor", { success: Schema.Number })

export const WindowSetZoomFactor = Rpc.make("WindowSetZoomFactor", {
  payload: { factor: Schema.Number },
})

export const WindowGetZoomLevel = Rpc.make("WindowGetZoomLevel", { success: Schema.Literals(desktopZoomLevels) })

export const WindowSetZoomLevel = Rpc.make("WindowSetZoomLevel", {
  payload: { level: Schema.Literals(desktopZoomLevels) },
})

export const WindowGetPinchZoomEnabled = Rpc.make("WindowGetPinchZoomEnabled", {
  success: Schema.Boolean,
})

export const WindowSetPinchZoomEnabled = Rpc.make("WindowSetPinchZoomEnabled", {
  payload: { enabled: Schema.Boolean },
})

export const WindowSetTitlebar = Rpc.make("WindowSetTitlebar", {
  payload: {
    theme: Schema.Struct({
      mode: Schema.Literals(["light", "dark"]),
      scheme: Schema.optionalKey(Schema.Literals(["system", "light", "dark"])),
    }),
  },
})

export const WindowSetTrafficLightsPosition = Rpc.make("WindowSetTrafficLightsPosition", {
  payload: { x: Schema.Number, y: Schema.Number },
})

export const WindowSetTaskbarBadge = Rpc.make("WindowSetTaskbarBadge", {
  payload: { count: Schema.Int, description: Schema.String },
})

export const WindowRequestAttention = Rpc.make("WindowRequestAttention")

export const WindowSetTaskbarProgress = Rpc.make("WindowSetTaskbarProgress", {
  payload: { mode: Schema.Literals(["none", "indeterminate", "paused", "error"]) },
})

export const WindowSetWorking = Rpc.make("WindowSetWorking", {
  payload: { working: Schema.Boolean },
})

export const WindowShowToast = Rpc.make("WindowShowToast", {
  payload: { tag: Schema.String, title: Schema.String, body: Schema.String },
})

export const WindowDismissToast = Rpc.make("WindowDismissToast", { payload: { tag: Schema.String } })

export const WindowRpcs = RpcGroup.make(
  WindowRequestAttention,
  WindowRequestMicrophone,
  WindowSetVoiceCallActive,
  WindowThemeReady,
  WindowGetFocused,
  WindowCapture,
  WindowShareable,
  WindowShareCapture,
  WindowShareSettings,
  WindowGetFullscreen,
  WindowSetFocus,
  WindowShow,
  WindowOpenSettings,
  WindowGetZoomFactor,
  WindowSetZoomFactor,
  WindowGetZoomLevel,
  WindowSetZoomLevel,
  WindowGetPinchZoomEnabled,
  WindowSetPinchZoomEnabled,
  WindowSetTitlebar,
  WindowSetTrafficLightsPosition,
  WindowSetTaskbarBadge,
  WindowSetTaskbarProgress,
  WindowSetWorking,
  WindowShowToast,
  WindowDismissToast,
)
