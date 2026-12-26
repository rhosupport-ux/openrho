import type { Platform } from "@openrho/app/desktop"
import type { ElectronAPI } from "../api-types"
import { setPinchZoomEnabled, setZoomLevel, webviewZoom, zoomLevel } from "../window/zoom"
import { windowFullscreen } from "../window/fullscreen"
import { DragCancelEvent } from "../../shared/ipc-transport"
import { createPluginBridge } from "../plugins"
import { createDeepLinks } from "../startup/deep-links"
import { createDesktopFiles } from "./files"
import { createDesktopMenuAction } from "./menu"
import { createDesktopNotify } from "./notifications"
import { createDesktopStorage } from "./storage"

export type DesktopWindowState = {
  id: string
  version: string
  settingsWindow?: boolean
}

export function createDesktopPlatform(api: ElectronAPI, windowState: DesktopWindowState): Platform {
  const os = desktopOS()

  return {
    platform: "desktop",
    os,
    version: windowState.version,
    windowID: windowState.id,
    settingsWindow: windowState.settingsWindow,
    openSettingsWindow: (url) => api.openSettingsWindow(url),
    ...createDesktopFiles(api, os),
    ...createDesktopStorage(api),
    exportDebugLogs: () => api.exportDebugLogs(),
    setForceFocus: (enabled) => api.setForceFocus(enabled),
    recordFatalRendererError: (error) => api.recordFatalRendererError(error),
    restart: async () => api.relaunch(),
    ...createDesktopNotify(api, os),
    onSystemResume: (callback) => api.onSystemResumed(callback),
    requestAttention: () => api.requestAttention(),
    comeForward: async () => {
      await api.showWindow()
      await api.setWindowFocus()
    },
    fetch: (input, init) => {
      if (input instanceof Request) return fetch(input)

      return fetch(input, init)
    },
    webviewZoom,
    zoomLevel,
    setZoomLevel,
    windowFullscreen,
    requestMicrophone: () => api.requestMicrophone(),
    captureWindow: api.captureWindow,
    sharedWindows: {
      list: api.shareableWindows,
      capture: api.captureSharedWindow,
      settings: api.openScreenSettings,
    },
    setVoiceCallActive: (active) => api.setVoiceCallActive(active),
    voice: api.voice,
    dictation: api.dictation,
    ear: api.ear,
    setTrafficLightsPosition: (position) => api.setTrafficLightsPosition(position),
    getPinchZoomEnabled: () => api.getPinchZoomEnabled(),
    setPinchZoomEnabled,
    shareCommand: () => api.shareCommand(),
    commandLinkStatus: () => api.commandLinkStatus(),
    addCommandLink: () => api.addCommandLink(),
    removeCommandLink: () => api.removeCommandLink(),
    modelFeedback: (feedback) => api.modelFeedback(feedback),
    getSpellcheckEnabled: () => api.getSpellcheckEnabled(),
    setSpellcheckEnabled: (enabled) => api.setSpellcheckEnabled(enabled),
    getSmoothScrollingEnabled: () => api.getSmoothScrollingEnabled(),
    setSmoothScrollingEnabled: (enabled) => api.setSmoothScrollingEnabled(enabled),
    getKeepServiceRunning: () => api.getKeepServiceRunning(),
    setKeepServiceRunning: (enabled) => api.setKeepServiceRunning(enabled),
    getKeepComputerAwake: () => api.getKeepComputerAwake(),
    setKeepComputerAwake: (enabled) => api.setKeepComputerAwake(enabled),
    setWorking: (working) => {
      void api.setWorking(working).catch(() => undefined)
    },
    getPhoneReady: () => api.getPhoneReady(),
    setPhoneReady: (value) => api.setPhoneReady(value),
    onDeepLinks: createDeepLinks(api),
    onDragCancel: (callback) => {
      window.addEventListener(DragCancelEvent, callback)

      return () => window.removeEventListener(DragCancelEvent, callback)
    },
    runDesktopMenuAction: createDesktopMenuAction(api),
    checkAppExists: async (appName) => {
      return api.checkAppExists(appName)
    },
    slicers: api.slicers,
    slice: api.slice,
    plugins: createPluginBridge(),
  }
}

function desktopOS() {
  if (navigator.userAgent.includes("Mac")) return "macos"

  if (navigator.userAgent.includes("Windows")) return "windows"

  if (navigator.userAgent.includes("Linux")) return "linux"

  return undefined
}
