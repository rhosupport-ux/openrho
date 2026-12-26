/**
 * VoiceKit: the on-device voice an app ships with. It fetches the model on first use (checked, see
 * fetch.ts), runs the engine in its own process, streams speech as frames, stops on request,
 * and keeps a status a settings screen can show as it is. Turning it off ends the engine process.
 */
import { join } from "node:path"

import { downloadBytes, MODEL_FILE_KEYS, type PocketConfig } from "./config"
import { ensureModel, modelPresent, type FetchOptions } from "./download"

export type VoiceKitStatus =
  | { state: "off" }
  | { state: "unavailable"; reason: string }
  | { state: "needs_download"; bytes: number }
  | { state: "downloading"; done: number; total: number }
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready" }
  | { state: "speaking" }
  | { state: "error"; reason: string };

export interface Frame { samples: Float32Array; sampleRate: number }

/** The engine process as the kit sees it. The desktop app gives an Electron utility process; tests give a fake. */
export interface EngineProcess {
  readonly pid: number | undefined
  post(message: unknown): void
  onMessage(listener: (message: unknown) => void): void
  onExit(listener: (code: number | null, stderr: string) => void): void
  kill(): void
}

export interface VoiceKitOptions {
  config: PocketConfig
  /** Where the model and voice files live once fetched. */
  dir: string
  enabled?: boolean
  fetch?: FetchOptions["fetch"]
  /** Start a new engine process. */
  engine: () => EngineProcess
  /** Why the engine cannot run in this build, or null when it can. */
  unavailable?: () => string | null
}

export class VoiceKit {
  private readonly config: PocketConfig;
  private readonly dir: string;
  private readonly options: VoiceKitOptions;
  private enabledFlag: boolean;
  private current: VoiceKitStatus;
  private child: EngineProcess | null = null;
  private starting: Promise<void> | null = null;
  // Bumped by the off switch: a start begun before it may not spawn or report ready after it.
  private generation = 0;
  private download: AbortController | null = null;
  private readonly listeners = new Set<(status: VoiceKitStatus) => void>();
  private nextId = 1;
  private speaking: { id: number; push: (event: SpeakEvent) => void; stopped: boolean } | null = null;

  constructor(options: VoiceKitOptions) {
    this.options = options;
    this.config = options.config;
    this.dir = options.dir;
    this.enabledFlag = options.enabled ?? true;
    this.current = this.restingStatus();
  }

  get enabled(): boolean { return this.enabledFlag; }
  status(): VoiceKitStatus { return this.current; }
  childPid(): number | null { return this.child?.pid ?? null; }

  onStatus(listener: (status: VoiceKitStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private set(status: VoiceKitStatus): void {
    this.current = status;
    for (const listener of this.listeners) listener(status);
  }

  private restingStatus(): VoiceKitStatus {
    if (!this.enabledFlag) return { state: "off" };
    const reason = this.options.unavailable?.() ?? null;
    if (reason) return { state: "unavailable", reason };
    return modelPresent(this.config, this.dir) ? { state: "idle" } : { state: "needs_download", bytes: downloadBytes(this.config) };
  }

  /** The off switch. Off ends the engine process at once; on brings back the resting status. */
  async setEnabled(on: boolean): Promise<void> {
    this.enabledFlag = on;
    if (!on) {
      this.generation += 1;
      this.download?.abort();
      this.stop();
      await this.endChild();
      this.set({ state: "off" });
    } else if (this.current.state === "off") {
      this.set(this.restingStatus());
    }
  }

  /** Fetch what is missing and start the engine. Resolves once it can speak. */
  async prepare(onProgress?: (done: number, total: number) => void): Promise<void> {
    if (!this.enabledFlag) throw new Error("the on-device voice is off");
    if (this.child && (this.current.state === "ready" || this.current.state === "speaking")) return;
    this.starting ??= this.start(onProgress).finally(() => { this.starting = null; });
    return this.starting;
  }

  private async start(onProgress?: (done: number, total: number) => void): Promise<void> {
    const resting = this.restingStatus();
    if (resting.state === "unavailable") { this.set(resting); throw new Error(resting.reason); }
    const generation = this.generation;
    const stillOn = (): void => { if (generation !== this.generation) throw new Error("the on-device voice is off"); };
    try {
      if (!modelPresent(this.config, this.dir)) {
        this.set({ state: "downloading", done: 0, total: downloadBytes(this.config) });
        this.download = new AbortController();
        const signal = this.download.signal;
        await ensureModel(this.config, this.dir, {
          ...(this.options.fetch ? { fetch: this.options.fetch } : {}),
          signal,
          onProgress: (done, total) => { if (generation !== this.generation) return; this.set({ state: "downloading", done, total }); onProgress?.(done, total); },
        });
        stillOn();
      }
      this.set({ state: "loading" });
      await this.spawn();
      stillOn();
      this.set({ state: "ready" });
    } catch (error) {
      if (generation !== this.generation) {
        // Switched off meanwhile: whatever this start made goes, and the status stays off.
        await this.endChild();
        throw new Error("the on-device voice is off");
      }
      await this.endChild();
      const reason = (error as Error).message;
      this.set(this.enabledFlag ? { state: "error", reason } : { state: "off" });
      throw error;
    } finally {
      this.download = null;
    }
  }

  private spawn(): Promise<void> {
    const child = this.options.engine()
    this.child = child
    const files = Object.fromEntries(MODEL_FILE_KEYS.map((key) => [key, join(this.dir, this.config.model.files[key].name)]))
    const voices = Object.fromEntries(this.config.voices.map((voice) => [voice.id, join(this.dir, voice.file.name)]))
    return new Promise<void>((resolve, reject) => {
      let loaded = false
      child.onMessage((raw) => {
        const message = raw as EngineMessage
        if (message.type === "ready") {
          loaded = true
          resolve()
        } else if (message.type === "error" && message.id === undefined && !loaded) reject(new Error(message.message))
        else this.route(message)
      })
      child.onExit((code, stderr) => {
        if (this.child === child) this.child = null
        const last = stderr.trim().split("\n").pop()
        const reason = `the on-device engine stopped${loaded ? "" : " while loading"} (exit ${code ?? "signal"})${last ? `: ${last}` : ""}`
        if (!loaded) return reject(new Error(reason))
        this.speaking?.push({ kind: "error", message: reason })
        if (this.enabledFlag && this.current.state !== "off") this.set({ state: "error", reason })
      })
      child.post({ type: "load", files, voices, numThreads: this.config.model.numThreads })
    })
  }

  private route(message: EngineMessage): void {
    const turn = this.speaking;
    if (!turn || message.type === "ready" || message.id !== turn.id) return;
    if (message.type === "frame") turn.push({ kind: "frame", frame: { samples: message.samples, sampleRate: message.sampleRate } });
    else if (message.type === "done") turn.push({ kind: "done" });
    else turn.push({ kind: "error", message: message.message });
  }

  /** Speak `text`, yielding frames as the engine makes them. One utterance at a time; a new one stops the last. */
  async *speak(text: string, options: { voice?: string; speed?: number } = {}): AsyncGenerator<Frame> {
    if (!this.enabledFlag) throw new Error("the on-device voice is off");
    const voice = options.voice ?? this.config.defaultVoice;
    if (!this.config.voices.some((row) => row.id === voice)) throw new Error(`there is no on-device voice named ${voice}`);
    this.stop();
    await this.prepare();
    // The off switch may have been pressed while it was starting.
    if (!this.enabledFlag || !this.child) throw new Error("the on-device voice is off");
    const id = this.nextId++;
    const events: SpeakEvent[] = [];
    let wake: (() => void) | null = null;
    const turn = { id, stopped: false, push: (event: SpeakEvent) => { events.push(event); wake?.(); } };
    this.speaking = turn;
    this.set({ state: "speaking" });
    this.child!.post({ type: "speak", id, text, voice, speed: options.speed ?? 1 });
    let finished = false;
    try {
      while (!turn.stopped) {
        const event = events.shift();
        if (!event) { await new Promise<void>((resolve) => { wake = resolve; }); wake = null; continue; }
        if (event.kind === "frame") yield event.frame;
        else if (event.kind === "done") { finished = true; return; }
        else { finished = true; throw new Error(event.message); }
      }
    } finally {
      if (this.speaking === turn) {
        this.speaking = null;
        // The caller walked away mid-sentence: the engine drops the rest.
        if (!turn.stopped && !finished && this.child) this.child.post({ type: "stop", id });
        if (this.current.state === "speaking") this.set({ state: "ready" });
      }
    }
  }

  /** Stop the current utterance at once; the engine drops the rest of it. */
  stop(): void {
    const turn = this.speaking;
    if (!turn) return;
    turn.stopped = true;
    if (this.child) this.child.post({ type: "stop", id: turn.id });
    turn.push({ kind: "done" });
  }

  private async endChild(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.child = null;
    await new Promise<void>((resolve) => {
      child.onExit(() => resolve())
      child.kill()
    })
  }

  /** Stop speaking and end the engine process. */
  async close(): Promise<void> {
    this.stop();
    await this.endChild();
    if (this.current.state !== "off") this.set(this.restingStatus());
  }
}

type SpeakEvent = { kind: "frame"; frame: Frame } | { kind: "done" } | { kind: "error"; message: string };
type EngineMessage =
  | { type: "ready"; sampleRate: number; loadMs: number }
  | { type: "frame"; id: number; samples: Float32Array; sampleRate: number }
  | { type: "done"; id: number; stopped: boolean }
  | { type: "error"; id?: number; message: string };
