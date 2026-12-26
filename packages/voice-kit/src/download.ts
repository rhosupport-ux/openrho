/**
 * The checked download: each file is fetched on first use into `<name>.part`, resumed with a Range
 * request when a part is already there, hashed as it lands, and kept only when its size and SHA-256
 * match the config. A file that does not match is deleted and refused; nothing unverified is ever
 * loaded. A verified file gets a `<name>.sha256` marker, so later starts check size and marker only.
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, statSync, writeSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { allFiles, type PocketConfig, type PocketFile } from "./config";

export class ChecksumError extends Error {
  constructor(readonly file: string, why: string) { super(`${file} was refused: ${why}; it was deleted and will be fetched again next time`); this.name = "ChecksumError"; }
}

export interface FetchOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Bytes of this file on disk so far, and its pinned size. */
  onProgress?: (done: number, total: number) => void;
}

const marker = (dir: string, file: PocketFile): string => join(dir, `${file.name}.sha256`);

/** True when the file is on disk at its pinned size with a marker for its pinned SHA-256. */
export function fileVerified(file: PocketFile, dir: string): boolean {
  try {
    return statSync(join(dir, file.name)).size === file.bytes && readFileSync(marker(dir, file), "utf8").trim() === file.sha256;
  } catch { return false; }
}

async function hashInto(hash: ReturnType<typeof createHash>, path: string): Promise<void> {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
}

/** Fetch one file into `dir` (resuming a part), verify it, and return its path. */
export async function ensureFile(file: PocketFile, dir: string, options: FetchOptions = {}): Promise<string> {
  const final = join(dir, file.name);
  if (fileVerified(file, dir)) { options.onProgress?.(file.bytes, file.bytes); return final; }
  mkdirSync(dir, { recursive: true });
  const part = `${final}.part`;
  let start = existsSync(part) ? statSync(part).size : 0;
  if (start >= file.bytes) { rmSync(part, { force: true }); start = 0; }
  const doFetch = options.fetch ?? fetch;
  const response = await doFetch(file.url, { headers: start ? { range: `bytes=${start}-` } : {}, signal: options.signal ?? null, redirect: "follow" });
  if (response.status !== 200 && response.status !== 206) throw new Error(`${file.name} could not be fetched (HTTP ${response.status})`);
  // A server that ignores the Range sends the whole file again: start the part over.
  if (response.status === 200) start = 0;
  const hash = createHash("sha256");
  if (start) await hashInto(hash, part);
  const fd = openSync(part, start ? "a" : "w");
  let done = start;
  let over = false;
  try {
    if (!response.body) throw new Error(`${file.name} came back empty`);
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      if (done + chunk.byteLength > file.bytes) { over = true; break; }
      writeSync(fd, chunk);
      hash.update(chunk);
      done += chunk.byteLength;
      options.onProgress?.(done, file.bytes);
    }
  } finally { closeSync(fd); }
  if (over) { rmSync(part, { force: true }); throw new ChecksumError(file.name, "the server sent more bytes than the pinned size"); }
  if (done !== file.bytes) throw new Error(`${file.name} stopped at ${done} of ${file.bytes} bytes; it will resume next time`);
  if (hash.digest("hex") !== file.sha256) { rmSync(part, { force: true }); throw new ChecksumError(file.name, "its SHA-256 does not match"); }
  renameSync(part, final);
  writeFileSync(marker(dir, file), `${file.sha256}\n`);
  return final;
}

/** True when every file is verified in `dir`. */
export const filesPresent = (files: readonly PocketFile[], dir: string): boolean => files.every((file) => fileVerified(file, dir));

/** Fetch every missing file, one at a time, reporting bytes across the whole set. */
export async function ensureFiles(files: readonly PocketFile[], dir: string, options: FetchOptions = {}): Promise<void> {
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  let before = 0;
  for (const file of files) {
    await ensureFile(file, dir, { ...options, onProgress: (done) => options.onProgress?.(before + done, total) });
    before += file.bytes;
  }
}

/** True when every model and voice file is verified in `dir`. */
export const modelPresent = (config: PocketConfig, dir: string): boolean => filesPresent(allFiles(config), dir);

export const ensureModel = (config: PocketConfig, dir: string, options: FetchOptions = {}): Promise<void> => ensureFiles(allFiles(config), dir, options);
