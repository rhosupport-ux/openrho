/**
 * The ear process's messages, and the spotter it drives. Kept apart from the process entry so a test can give it a
 * fake spotter and a fake port: the protocol is what is checked, not sherpa-onnx.
 */
export type KwsFiles = Record<"encoder" | "decoder" | "joiner" | "tokens", string>

export type KwsMessage =
  | {
      type: "load"
      files: KwsFiles
      keywords: string
      numThreads: number
      score: number
      threshold: number
    }
  | { type: "start" | "stop"; id: number }
  | { type: "hear"; id: number; samples: Float32Array }

export type KwsStream = {
  acceptWaveform(wave: { samples: Float32Array; sampleRate: number }): void
}

export type KwsSpotter = {
  createStream(): KwsStream
  isReady(stream: KwsStream): boolean
  decode(stream: KwsStream): void
  getResult(stream: KwsStream): { keyword: string }
  reset(stream: KwsStream): void
}

export type KwsPort = {
  postMessage(message: unknown): void
  on(event: "message", listener: (event: { data: KwsMessage }) => void): void
}

/** Wires a port to a spotter. The spotter is made on load and replaced only by another load. */
export function createKwsChild(port: KwsPort, makeSpotter: (config: unknown) => KwsSpotter) {
  let spotter: KwsSpotter | undefined
  let current: { id: number; stream: KwsStream } | undefined

  const guarded = (id: number | undefined, run: () => void) => {
    try {
      run()
    } catch (error) {
      port.postMessage({ type: "error", id, message: error instanceof Error ? error.message : String(error) })
    }
  }

  port.on("message", ({ data: message }) =>
    guarded("id" in message ? message.id : undefined, () => {
      if (message.type === "load") {
        spotter = makeSpotter({
          featConfig: { sampleRate: 16_000, featureDim: 80 },
          modelConfig: {
            transducer: message.files,
            tokens: message.files.tokens,
            numThreads: message.numThreads,
            provider: "cpu",
            debug: 0,
          },
          keywordsFile: message.keywords,
          keywordsScore: message.score,
          keywordsThreshold: message.threshold,
          maxActivePaths: 4,
          // Frames of quiet (40 ms each) the call must be followed by. "Hey Rho" and "Hey, row" are one sound, and the
          // talk opens its own microphone after the call, so the ear waits for that breath and "Hey, row the boat"
          // runs on past it. Measured with synthetic voices, 25 Dec: 39 of 42 such lines woke it at 2, 2 of 42 at 8,
          // and "Hey Rho" was heard as often as before.
          numTrailingBlanks: 8,
        })
        port.postMessage({ type: "ready" })
        return
      }

      if (message.type === "start") {
        if (!spotter) throw new Error("the ear is not loaded")
        current = { id: message.id, stream: spotter.createStream() }
        return
      }

      if (current?.id !== message.id) return
      if (message.type === "stop") {
        current = undefined
        return
      }
      if (message.type !== "hear") return

      const stream = current.stream
      stream.acceptWaveform({ samples: message.samples, sampleRate: 16_000 })
      while (spotter!.isReady(stream)) {
        spotter!.decode(stream)
        const result = spotter!.getResult(stream)

        if (result.keyword) {
          port.postMessage({ type: "heard", id: current.id, keyword: result.keyword })
          spotter!.reset(stream)
        }
      }
    }),
  )
}
