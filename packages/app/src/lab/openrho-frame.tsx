import type { ParentProps } from "solid-js"
import { OpenRhoFrame } from "@/openrho/frame"
import { ReaderProvider } from "@/voice-read/context"
import { SessionReaderProvider } from "@/voice-read/session"
import { ServerConnection } from "@/runtime/server/registry"
import { LAB_DIRECTORY, LAB_SERVER } from "./dialog-runtime"

/** OpenRho's frame with what its message box reads from the window around it. Goes inside `DialogLabRuntime`. */
export function OpenRhoLabFrame(props: ParentProps) {
  return (
    <OpenRhoFrame.Provider value={() => true}>
      <ReaderProvider>
        <SessionReaderProvider
          server={ServerConnection.key(LAB_SERVER)}
          directory={() => LAB_DIRECTORY}
          sessionID={() => undefined}
        >
          {props.children}
        </SessionReaderProvider>
      </ReaderProvider>
    </OpenRhoFrame.Provider>
  )
}
