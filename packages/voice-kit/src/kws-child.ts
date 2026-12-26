// The ear's utility process entry: the keyword model lives in its own process, like the voice and dictation engines.
import { createRequire } from "node:module"
import { createKwsChild, type KwsPort, type KwsSpotter } from "./kws-protocol"

// SAFETY: this file only runs as an Electron utility process, where parentPort is always there.
const port = (process as unknown as { parentPort: KwsPort }).parentPort

createKwsChild(port, (config) => {
  const sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as {
    KeywordSpotter: new (config: unknown) => KwsSpotter
  }

  return new sherpa.KeywordSpotter(config)
})
