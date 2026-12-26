/**
 * The engine process. The desktop app starts this file with Electron's utilityProcess (the app turns the
 * runAsNode fuse off, so it cannot be forked as plain Node) and talks to it with messages only:
 *   in:  load {files, voices, numThreads} · speak {id, text, voice, speed} · stop {id}
 *   out: ready {sampleRate, loadMs} · frame {id, samples, sampleRate} · done {id, stopped} · error {id?, message}
 * Running it in its own process keeps the native runtime's threads and memory off the app's event
 * loop, and a crash here costs the voice, never the app.
 */
import { createRequire } from "node:module";

type Wave = { samples: Float32Array; sampleRate: number };
type Sherpa = {
  OfflineTts: new (config: unknown) => {
    sampleRate: number;
    generateAsync(request: unknown): Promise<Wave>;
  };
  readWave(path: string, enableExternalBuffer: boolean): Wave;
};
type Message =
  | { type: "load"; files: Record<string, string>; voices: Record<string, string>; numThreads: number }
  | { type: "speak"; id: number; text: string; voice: string; speed?: number }
  | { type: "stop"; id: number };

// `process.parentPort` is Electron's utility-process port. It is absent under plain Node.
const port = (process as unknown as { parentPort: { postMessage(message: unknown): void; on(event: "message", listener: (event: { data: Message }) => void): void } }).parentPort
const send = (message: unknown): void => port.postMessage(message)
let tts: InstanceType<Sherpa["OfflineTts"]> | null = null;
let sherpa: Sherpa | null = null;
let voicePaths: Record<string, string> = {};
const voices = new Map<string, Wave>();
const stopped = new Set<number>();
let queue: Promise<void> = Promise.resolve();

function load(message: Extract<Message, { type: "load" }>): void {
  const started = performance.now();
  try {
    sherpa = createRequire(import.meta.url)("sherpa-onnx-node") as Sherpa;
    tts = new sherpa.OfflineTts({
      model: { pocket: message.files, numThreads: message.numThreads, provider: "cpu", debug: 0 },
      // One sentence per callback: the first sentence plays while the rest are made.
      maxNumSentences: 1,
    });
    voicePaths = message.voices;
    send({ type: "ready", sampleRate: tts.sampleRate, loadMs: Math.round(performance.now() - started) });
  } catch (error) {
    send({ type: "error", message: `the on-device engine could not start: ${(error as Error).message}` });
    process.exit(2);
  }
}

async function speak(message: Extract<Message, { type: "speak" }>): Promise<void> {
  if (!tts || !sherpa) { send({ type: "error", id: message.id, message: "the engine is not loaded" }); return; }
  try {
    let reference = voices.get(message.voice);
    if (!reference) {
      const path = voicePaths[message.voice];
      if (!path) throw new Error(`no voice named ${message.voice}`);
      // Electron refuses native memory handed to JavaScript ("External buffers are not allowed"), so every
      // array the engine returns here has to be a copy.
      reference = sherpa.readWave(path, false);
      voices.set(message.voice, reference);
    }
    const sampleRate = tts.sampleRate;
    await tts.generateAsync({
      text: message.text,
      enableExternalBuffer: false,
      generationConfig: { referenceAudio: reference.samples, referenceSampleRate: reference.sampleRate, speed: message.speed ?? 1 },
      onProgress: (info: { samples: Float32Array }) => {
        if (stopped.has(message.id)) return 0;
        if (info.samples.length) send({ type: "frame", id: message.id, samples: new Float32Array(info.samples), sampleRate });
        return 1;
      },
    });
    send({ type: "done", id: message.id, stopped: stopped.delete(message.id) });
  } catch (error) {
    stopped.delete(message.id);
    send({ type: "error", id: message.id, message: (error as Error).message });
  }
}

port.on("message", ({ data: message }) => {
  if (message.type === "load") load(message);
  else if (message.type === "speak") queue = queue.then(() => speak(message));
  else if (message.type === "stop") stopped.add(message.id);
})
