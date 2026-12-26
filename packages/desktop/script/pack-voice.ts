import { allFiles, ChecksumError, ensureFiles, loadPocketConfig, type PocketFile } from "@openrho/voice-kit"
import { mkdir, readdir, rm } from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

/**
 * Puts the voice that reads aloud beside the app, so nobody waits for it: each file at its pinned size and SHA-256, or
 * the build fails. Files an earlier build left are read again, and kept only when they still match.
 */
export async function packVoice(
  dir: string,
  files: readonly PocketFile[] = allFiles(loadPocketConfig()),
  fetchFile: typeof fetch = fetch,
  waits: readonly number[] = [5_000, 20_000, 60_000, 120_000],
) {
  await mkdir(dir, { recursive: true })

  const matches = await Promise.all(
    files.map(async (file) => {
      const kept = Bun.file(path.join(dir, file.name))

      if (!(await kept.exists())) return false

      return new Bun.CryptoHasher("sha256").update(await kept.arrayBuffer()).digest("hex") === file.sha256
    }),
  )

  const keep = new Set(files.filter((_, index) => matches[index]).flatMap((file) => [file.name, `${file.name}.sha256`]))
  const drop = (await readdir(dir)).filter((name) => !keep.has(name))
  await Promise.all(drop.map((name) => rm(path.join(dir, name))))

  // The host answers 504 for minutes now and then. What arrived stays, so another try goes on from there.
  for (const wait of waits) {
    const error = await ensureFiles(files, dir, { fetch: fetchFile }).then(
      () => undefined,
      (error: unknown) => error,
    )

    if (error === undefined) return

    if (error instanceof ChecksumError) throw error
    console.warn(`${error instanceof Error ? error.message : error}; trying again in ${wait / 1000} s`)
    await sleep(wait)
  }

  await ensureFiles(files, dir, { fetch: fetchFile })
}
