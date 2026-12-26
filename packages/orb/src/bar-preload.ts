import { contextBridge, ipcRenderer } from "electron"

// All the page in the bar may ask of the orb: to be as tall as its chat box, to go, and to look at the screen.
contextBridge.exposeInMainWorld("orbBar", {
  height: (px: number) => ipcRenderer.send("orb-bar:height", px),
  close: () => ipcRenderer.send("orb-bar:close"),
  // One picture of the screen, or why not. The orb asks the person first.
  look: () => ipcRenderer.invoke("orb-bar:look"),
})
