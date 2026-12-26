declare global {
  // Chromium has it; the DOM types do not yet.
  interface AudioContextOptions {
    sinkId?: string | { type: "none" }
  }
}

export type Capture = { stop(): void }

/** Opens the microphone and hands its sound over as 16-bit mono at `rate` (16 kHz to hear words), with how loud it was (0 to 1). */
export async function openMicrophone(
  onSound: (samples: Uint8Array<ArrayBuffer>, level: number) => void,
  rate = 16_000,
): Promise<Capture> {
  // At this rate the browser resamples the microphone, whatever its own rate is. With no speaker to play to, nothing
  // waits for one to wake up: measured, that lost the first two seconds of the first dictation.
  const context = new AudioContext({ sampleRate: rate, sinkId: { type: "none" } })

  // Side by side, so nothing said while the audio code loads is lost.
  const [stream, loaded] = await Promise.allSettled([
    navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    }),
    context.audioWorklet.addModule(new URL("./capture-worklet.js?no-inline", import.meta.url)),
  ])

  const stop = () => {
    if (stream.status === "fulfilled") stream.value.getTracks().forEach((track) => track.stop())
    void context.close()
  }

  if (stream.status === "rejected" || loaded.status === "rejected") {
    stop()

    throw new Error("The microphone did not open", {
      cause: stream.status === "rejected" ? stream.reason : undefined,
    })
  }

  const node = new AudioWorkletNode(context, "dictation-capture", { numberOfOutputs: 0 })
  node.port.onmessage = (event: MessageEvent<Float32Array>) => {
    const samples = Int16Array.from(event.data, (value) => Math.max(-32768, Math.min(32767, value * 32768)))
    const loudness = Math.sqrt(event.data.reduce((sum, value) => sum + value * value, 0) / event.data.length)
    onSound(new Uint8Array(samples.buffer), Math.min(1, loudness * 8))
  }

  context.createMediaStreamSource(stream.value).connect(node)

  return { stop }
}
