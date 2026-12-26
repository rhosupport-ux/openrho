export type TurnSettings = {
  /** Silero's speech probability threshold: higher means only clearer speech counts. */
  readonly threshold: number
  /** Silence that ends a turn, in milliseconds. */
  readonly pauseMs: number
  /** Minimum speech before a cut-in, in milliseconds: higher is less eager. */
  readonly interruptMs: number
}

export type TurnConfig = {
  readonly defaults: TurnSettings
}

export function turnSettings(config: TurnConfig, settings: TurnSettings): TurnSettings {
  if (!Number.isFinite(settings.threshold) || settings.threshold < 0.05 || settings.threshold > 0.95)
    throw new Error("Speech threshold must be between 0.05 and 0.95.")
  if (!Number.isFinite(settings.pauseMs) || settings.pauseMs < 200 || settings.pauseMs > 5_000)
    throw new Error("Pause must be between 200 and 5000 milliseconds.")
  if (!Number.isFinite(settings.interruptMs) || settings.interruptMs < 0 || settings.interruptMs > 1_000)
    throw new Error("Cut-in speech must be between 0 and 1000 milliseconds.")

  return settings
}

export function sileroConfig(model: string, settings: TurnSettings) {
  return {
    sampleRate: 16_000,
    numThreads: 1,
    provider: "cpu",
    debug: 0,
    sileroVad: {
      model,
      threshold: settings.threshold,
      minSilenceDuration: settings.pauseMs / 1000,
      minSpeechDuration: settings.interruptMs / 1000,
      windowSize: 512,
      maxSpeechDuration: 30,
    },
  }
}

export type SileroDetector = {
  acceptWaveform(samples: Float32Array): void
  isDetected(): boolean
  isEmpty(): boolean
  pop(): void
  flush(): void
  reset(): void
}

/** Rising speech is a cut-in now; a queued Silero segment means its configured silence has elapsed. */
export function createTurnDetection(detector: SileroDetector, on: (speaking: boolean) => void) {
  let speaking = false

  const drain = () => {
    while (!detector.isEmpty()) {
      detector.pop()
      if (speaking) on(false)
      speaking = false
    }
  }

  return {
    hear(samples: Float32Array) {
      detector.acceptWaveform(samples)
      if (detector.isDetected() && !speaking) {
        speaking = true
        on(true)
      }
      drain()
    },
    finish() {
      detector.flush()
      drain()
    },
    reset() {
      detector.reset()
      speaking = false
    },
  }
}
