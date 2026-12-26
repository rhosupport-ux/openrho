import { contextBridge, ipcRenderer } from "electron"
import { GestureChannel, LookChannel, type OrbBridge } from "../shared"

const bridge: OrbBridge = {
  onLook: (listener) => void ipcRenderer.on(LookChannel, (_event, look) => listener(look)),
  gesture: (gesture) => ipcRenderer.send(GestureChannel, gesture),
}

contextBridge.exposeInMainWorld("orb", bridge)
// Only the orb program listens: files let go of on the orb.
contextBridge.exposeInMainWorld("orbFiles", (files: unknown) => ipcRenderer.send("orb:files", files))
