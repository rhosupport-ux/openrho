/**
 * The Pocket TTS config: which model files to fetch, which voices ship, and the credit each one needs.
 * Everything a person hears comes from this file (pocket-tts.json beside this package, or the file
 * RHO_POCKET_TTS_CONFIG names), never from code. A config is accepted whole or refused whole: a voice
 * under a licence we have not read, a missing credit or an unpinned file refuses all of it.
 */
import { readFileSync } from "node:fs";
import shipped from "../pocket-tts.json" with { type: "json" };

export interface PocketFile { name: string; url: string; bytes: number; sha256: string }
export interface PocketVoice { id: string; label: string; licence: string; credit: string; source: string; file: PocketFile }
export interface PocketCloneLimits { min_clip_seconds: number; max_clip_seconds: number; requires_transcript: boolean }
export type PocketModelFileKey = "lmFlow" | "lmMain" | "encoder" | "decoder" | "textConditioner" | "vocabJson" | "tokenScoresJson";
export interface PocketConfig {
  engine: string;
  credit: string;
  creditsPage: string;
  licences: string[];
  model: { id: string; licence: string; source: string; numThreads: number; files: Record<PocketModelFileKey, PocketFile> };
  voices: PocketVoice[];
  defaultVoice: string;
  cloneLimits: PocketCloneLimits;
}

export const MODEL_FILE_KEYS: readonly PocketModelFileKey[] = ["lmFlow", "lmMain", "encoder", "decoder", "textConditioner", "vocabJson", "tokenScoresJson"];

export class PocketConfigError extends Error {
  constructor(message: string) { super(`Pocket TTS config refused: ${message}`); this.name = "PocketConfigError"; }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
// A stored file is named by the config, so the name must stay a plain file name inside the model folder.
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function checkFile(value: unknown, where: string): PocketFile {
  if (!isRecord(value)) throw new PocketConfigError(`${where} is not a file row`);
  const { name, url, bytes, sha256 } = value;
  if (typeof name !== "string" || !FILE_NAME.test(name)) throw new PocketConfigError(`${where} needs a plain file name`);
  if (typeof url !== "string" || !/^https:\/\/[^\s@]+$/.test(url)) throw new PocketConfigError(`${where} needs an https address`);
  if (!Number.isSafeInteger(bytes) || (bytes as number) <= 0) throw new PocketConfigError(`${where} needs its size in bytes`);
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) throw new PocketConfigError(`${where} needs a SHA-256`);
  return { name, url, bytes: bytes as number, sha256 };
}

/** Read and check a config; throws PocketConfigError naming the first problem. Never echoes the file. */
export function loadPocketConfig(file: string | URL | undefined = process.env.RHO_POCKET_TTS_CONFIG || undefined): PocketConfig {
  let raw: unknown = shipped;
  if (file) try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { throw new PocketConfigError("the file is missing or is not JSON"); }
  if (!isRecord(raw)) throw new PocketConfigError("the file is not an object");
  const { engine, credit, creditsPage, licences, model, voices, defaultVoice, cloneLimits } = raw;
  if (!text(engine) || !text(credit) || !text(creditsPage)) throw new PocketConfigError("engine, credit and creditsPage are required");
  if (!Array.isArray(licences) || !licences.length || !licences.every(text)) throw new PocketConfigError("licences lists the licences we have read");
  if (!isRecord(model) || !text(model.id) || !text(model.source) || !isRecord(model.files)) throw new PocketConfigError("model needs an id, a source and files");
  if (!licences.includes(model.licence as string)) throw new PocketConfigError("the model's licence is not one we have read");
  const threads = model.numThreads;
  if (!Number.isSafeInteger(threads) || (threads as number) < 1) throw new PocketConfigError("model.numThreads is a whole number from 1");
  const files = Object.fromEntries(MODEL_FILE_KEYS.map((key) => [key, checkFile((model.files as Record<string, unknown>)[key], `model file ${key}`)])) as Record<PocketModelFileKey, PocketFile>;
  if (!Array.isArray(voices) || !voices.length) throw new PocketConfigError("at least one voice is required");
  const checked: PocketVoice[] = voices.map((voice, index) => {
    if (!isRecord(voice) || typeof voice.id !== "string" || !/^[a-z0-9-]+$/.test(voice.id)) throw new PocketConfigError(`voice ${index} needs an id`);
    if (!text(voice.label) || !text(voice.source)) throw new PocketConfigError(`voice ${voice.id} needs a label and a source`);
    if (!licences.includes(voice.licence as string)) throw new PocketConfigError(`voice ${voice.id} carries a licence we have not read`);
    if (!text(voice.credit)) throw new PocketConfigError(`voice ${voice.id} needs its credit`);
    return { id: voice.id, label: voice.label, licence: voice.licence as string, credit: voice.credit, source: voice.source, file: checkFile(voice.file, `voice ${voice.id}`) };
  });
  if (new Set(checked.map((voice) => voice.id)).size !== checked.length) throw new PocketConfigError("voice ids repeat");
  const names = [...Object.values(files), ...checked.map((voice) => voice.file)].map((row) => row.name);
  if (new Set(names).size !== names.length) throw new PocketConfigError("two files share a name");
  if (!checked.some((voice) => voice.id === defaultVoice)) throw new PocketConfigError("defaultVoice is not one of the voices");
  if (!isRecord(cloneLimits) || !Number.isFinite(cloneLimits.min_clip_seconds) || !Number.isFinite(cloneLimits.max_clip_seconds)
    || (cloneLimits.min_clip_seconds as number) <= 0 || (cloneLimits.max_clip_seconds as number) < (cloneLimits.min_clip_seconds as number)
    || typeof cloneLimits.requires_transcript !== "boolean") throw new PocketConfigError("cloneLimits needs measured clip bounds");
  return {
    engine, credit, creditsPage, licences: licences as string[],
    model: { id: model.id, licence: model.licence as string, source: model.source, numThreads: threads as number, files },
    voices: checked, defaultVoice: defaultVoice as string,
    cloneLimits: { min_clip_seconds: cloneLimits.min_clip_seconds as number, max_clip_seconds: cloneLimits.max_clip_seconds as number, requires_transcript: cloneLimits.requires_transcript },
  };
}

/** Every file the engine needs, model first, then the voices. */
export const allFiles = (config: PocketConfig): PocketFile[] => [...MODEL_FILE_KEYS.map((key) => config.model.files[key]), ...config.voices.map((voice) => voice.file)];
export const downloadBytes = (config: PocketConfig): number => allFiles(config).reduce((sum, file) => sum + file.bytes, 0);
