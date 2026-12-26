/**
 * Streamed voices. The RHOBEAR voice: one OpenAI-shaped speech call to the route the app's voice catalogue
 * names (address, key variable and model all come from there), paid by a plan's voice hour or the key's API
 * credit, answered as WAV and handed back as one frame. The person's own provider (speakProvider): ElevenLabs
 * or any OpenAI-compatible speech service, with their key. Each runs only when the person chose it.
 */
import type { Frame } from "./kit";

export interface HostedRoute { baseUrl: string; key: string; model: string }

export class HostedVoiceError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "HostedVoiceError"; }
}

const REASONS: Record<number, string> = {
  401: "the RHOBEAR key was refused",
  402: "there is no voice time or credit left on this account",
  403: "this key cannot use the voice API",
  503: "the RHOBEAR voice is busy or switched off; try again shortly",
};

/** Read a 16-bit mono PCM WAV into samples. */
export function decodeWav(bytes: Buffer): Frame {
  if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error("the voice answer is not WAV audio");
  let offset = 12; let sampleRate = 0; let bits = 0;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (id === "fmt ") { sampleRate = bytes.readUInt32LE(offset + 12); bits = bytes.readUInt16LE(offset + 22); }
    if (id === "data") {
      if (bits !== 16 || !sampleRate) throw new Error("the voice answer is not 16-bit PCM");
      const end = Math.min(bytes.length, offset + 8 + (size || bytes.length));
      const samples = new Float32Array(Math.floor((end - offset - 8) / 2));
      for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(offset + 8 + i * 2) / 32768;
      return { samples, sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error("the voice answer has no audio");
}

/** One `/audio/speech` call. `signal` cancels the request itself, so a stopped reading stops the synthesis it pays for. */
export async function speakHosted(route: HostedRoute, text: string, voice: string, options: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<Frame> {
  const response = await (options.fetch ?? fetch)(`${route.baseUrl.replace(/\/+$/, "")}/audio/speech`, {
    method: "POST",
    headers: { authorization: `Bearer ${route.key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: route.model, voice, input: text, response_format: "wav" }),
    signal: options.signal ?? null,
  });
  if (!response.ok) throw new HostedVoiceError(response.status, REASONS[response.status] ?? `the RHOBEAR voice answered HTTP ${response.status}`);
  return decodeWav(Buffer.from(await response.arrayBuffer()));
}

/** The person's own speech service: how to call it, where, with which key, model and voice. */
export interface ProviderRoute { kind: "openai" | "elevenlabs"; label: string; baseUrl: string; key: string; model: string; voice: string }

// ElevenLabs answers raw 16-bit mono PCM at this rate (44.1 kHz PCM needs their Pro tier).
const ELEVENLABS_RATE = 24000;

function providerReason(label: string, status: number): string {
  if (status === 401 || status === 403) return `${label} refused the key`;
  if (status === 402) return `${label} says there is no credit left on that account`;
  if (status === 404) return `${label} does not know that voice or model`;
  if (status === 429) return `${label} says the account is over its rate or quota`;
  return `${label} answered HTTP ${status}`;
}

function decodePcm16(bytes: Buffer, sampleRate: number): Frame {
  const samples = new Float32Array(Math.floor(bytes.length / 2));
  for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(i * 2) / 32768;
  return { samples, sampleRate };
}

/**
 * One speech call to the person's own provider. The answer body is never shown (a provider may echo the request);
 * errors carry the provider's name and the HTTP status only. `signal` cancels the request itself.
 */
export async function speakProvider(route: ProviderRoute, text: string, options: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<Frame> {
  const base = route.baseUrl.replace(/\/+$/, "");
  const call: { url: string; auth: Record<string, string>; body: unknown } = route.kind === "elevenlabs"
    ? { url: `${base}/text-to-speech/${encodeURIComponent(route.voice)}?output_format=pcm_${ELEVENLABS_RATE}`, auth: { "xi-api-key": route.key }, body: { text, model_id: route.model } }
    : { url: `${base}/audio/speech`, auth: { authorization: `Bearer ${route.key}` }, body: { model: route.model, voice: route.voice, input: text, response_format: "wav" } };
  const response = await (options.fetch ?? fetch)(call.url, {
    method: "POST",
    headers: { ...call.auth, "content-type": "application/json" },
    body: JSON.stringify(call.body),
    signal: options.signal ?? null,
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new HostedVoiceError(response.status, providerReason(route.label, response.status));
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return route.kind === "elevenlabs" ? decodePcm16(bytes, ELEVENLABS_RATE) : decodeWav(bytes);
}
