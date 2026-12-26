import { contextBridge, ipcRenderer } from "electron"
import { BubbleChannel, NoteChannel, type BubbleBridge } from "../shared"

const bridge: BubbleBridge = {
  onNote: (listener) => void ipcRenderer.on(NoteChannel, (_event, look) => listener(look)),
  gesture: (gesture) => ipcRenderer.send(BubbleChannel, gesture),
}

contextBridge.exposeInMainWorld("bubble", bridge)
