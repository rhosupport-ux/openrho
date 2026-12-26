// Runs in the audio thread: hands the microphone's sound over in tenths of a second.
class DictationCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(1600)
    this.filled = 0
  }

  process(inputs) {
    const sound = inputs[0]?.[0]

    if (!sound) return true

    for (const sample of sound) {
      this.block[this.filled++] = sample

      if (this.filled < this.block.length) continue
      this.port.postMessage(this.block, [this.block.buffer])
      this.block = new Float32Array(1600)
      this.filled = 0
    }

    return true
  }
}

registerProcessor("dictation-capture", DictationCapture)
