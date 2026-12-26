import board from "./whiteboard.css?inline"
import excalidraw from "@excalidraw/excalidraw/index.css?inline"

/** Excalidraw's own look first, then ours over it. Loaded with the board, never with the app. */
export default `${excalidraw}\n${board}`
