/** One image of OpenRho's own web contents; never a display, another window, or another app. */
export async function captureOpenRhoWindow(contents: {
  isDestroyed(): boolean
  capturePage(): Promise<{ toPNG(): Uint8Array }>
}) {
  if (contents.isDestroyed()) return undefined
  const image = await contents.capturePage()

  return { data: Uint8Array.from(image.toPNG()), mime: "image/png" as const }
}

type Thumbnail = { isEmpty(): boolean; toPNG(): Uint8Array; toJPEG(quality: number): Uint8Array }

type Capturer = {
  getSources(options: {
    types: ("window" | "screen")[]
    thumbnailSize: { width: number; height: number }
  }): Promise<{ id: string; name: string; thumbnail: Thumbnail }[]>
}

/**
 * Windows only: the talk never gets a whole display, where other windows' private things stand. A list the system
 * refuses is an empty one.
 */
const windows = async (capturer: Capturer, width: number, height: number) =>
  (await capturer.getSources({ types: ["window"], thumbnailSize: { width, height } }).catch(() => [])).filter(
    (source) => source.name && !source.thumbnail.isEmpty(),
  )

// The floating orb and its chat box are our own too, in a program of their own (`packages/orb`): their ids are not this
// app's to know, so they are found by the names those two windows keep.
const ORB = ["Rho orb", "Rho chat"]

/**
 * The windows a person can pick from, each with a small picture. `status` is macOS' Screen Recording answer: without
 * it other programs' windows come back empty.
 */
export async function shareableWindows(capturer: Capturer, status: string, ours: readonly string[] = []) {
  // The list comes front to back. Ours is in front only because the person talks to it, so it is never "this window".
  const found = (await windows(capturer, 640, 400)).filter(
    (source) => !ours.includes(source.id) && !ORB.includes(source.name),
  )

  // Asked even when refused: macOS lists an app under Screen Recording only after it has tried once.
  if (status !== "granted") return { allowed: false, windows: [] }

  return {
    allowed: true,
    windows: found.map((source) => ({
      id: source.id,
      name: source.name,
      thumbnail: Uint8Array.from(source.thumbnail.toPNG()),
    })),
  }
}

/** One picture of the picked window with the title it has now, or nothing once it is gone. */
export async function captureSharedWindow(capturer: Capturer, id: string) {
  const found = (await windows(capturer, 1920, 1200)).find((source) => source.id === id)

  if (!found) return null

  return { data: Uint8Array.from(found.thumbnail.toJPEG(85)), mime: "image/jpeg" as const, name: found.name }
}
