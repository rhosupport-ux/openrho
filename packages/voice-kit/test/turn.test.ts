import { expect, test } from "bun:test"
import { createTurnDetection, sileroConfig, turnSettings } from "../src/turning"
import { loadTurnConfig } from "../src/turn-kit"

test("Silero speech starts once and a completed segment ends the turn", () => {
  const events: boolean[] = []
  let detected = false
  let segments = 0
  const detector = {
    acceptWaveform: () => {},
    isDetected: () => detected,
    isEmpty: () => segments === 0,
    pop: () => void segments--,
    flush: () => {},
    reset: () => {},
  }
  const turn = createTurnDetection(detector, (speaking) => events.push(speaking))

  turn.hear(new Float32Array(512))
  expect(events).toEqual([])
  detected = true
  turn.hear(new Float32Array(512))
  turn.hear(new Float32Array(512))
  expect(events).toEqual([true])
  segments = 1
  detected = false
  turn.hear(new Float32Array(512))
  expect(events).toEqual([true, false])
  turn.hear(new Float32Array(512))
  expect(events).toEqual([true, false])
})

test("the three call controls map to Silero and stay within usable bounds", () => {
  const config = loadTurnConfig()
  const settings = turnSettings(config, { threshold: 0.65, pauseMs: 1_400, interruptMs: 180 })

  expect(sileroConfig("/voice/silero.onnx", settings)).toMatchObject({
    sampleRate: 16_000,
    sileroVad: {
      model: "/voice/silero.onnx",
      threshold: 0.65,
      minSilenceDuration: 1.4,
      minSpeechDuration: 0.18,
    },
  })
  expect(() => turnSettings(config, { threshold: 2, pauseMs: 800, interruptMs: 120 })).toThrow("threshold")
  expect(() => turnSettings(config, { threshold: 0.5, pauseMs: 10, interruptMs: 120 })).toThrow("Pause")
  expect(() => turnSettings(config, { threshold: 0.5, pauseMs: 800, interruptMs: -1 })).toThrow("Cut-in")
})
