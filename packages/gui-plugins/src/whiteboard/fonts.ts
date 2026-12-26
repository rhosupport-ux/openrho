import { convertToExcalidrawElements, exportToCanvas, FONT_FAMILY, restoreElements } from "@excalidraw/excalidraw"
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types"
import { sameWords, type Scene, type SceneElement } from "./scene"

declare global {
  interface Window {
    EXCALIDRAW_ASSET_PATH?: string
  }
}

// Fonts are served beside the app. Excalidraw asks a public server when no path is set, and reads the path when a font
// first loads. "Open as whiteboard" gets there before any board is on the screen, so it is set here, where every way
// to a font passes.
if (typeof window !== "undefined") {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/"
  window.EXCALIDRAW_ASSET_PATH = `${base.endsWith("/") ? base : `${base}/`}excalidraw/`
}

const hand = FONT_FAMILY.Excalifont

/** The characters of each font a board has already loaded, so it asks for each one only once. */
export type LoadedFonts = Map<number, Set<string>>

const words = (item: Record<string, unknown>) => {
  if (item.type === "text") return typeof item.text === "string" ? item.text : undefined

  const label = item.label as { text?: unknown } | undefined

  return typeof label?.text === "string" ? label.text : undefined
}

const familyOf = (item: Record<string, unknown>) => {
  if (item.type === "text") return Number(item.fontFamily) || hand

  const label = item.label as { fontFamily?: unknown } | undefined

  return Number(label?.fontFamily) || Number(item.fontFamily) || hand
}

/**
 * Excalidraw paints a font for the first time only when it has to draw it. Words measured before that are measured in
 * a fallback and come out too narrow, cut at the last letter. So the font is asked for by drawing every character the
 * new pieces use, and only then may those pieces be measured.
 */
export async function loadFontsFor(elements: readonly Record<string, unknown>[], loaded: LoadedFonts = new Map()) {
  const need = new Map<number, Set<string>>()

  for (const item of elements) {
    const text = words(item)

    if (!text) continue
    const family = familyOf(item)
    const have = loaded.get(family) ?? new Set<string>()
    const fresh = [...String(text)].filter((char) => !have.has(char))

    if (!fresh.length) continue

    const set = need.get(family) ?? new Set<string>()

    fresh.forEach((char) => set.add(char))
    need.set(family, set)
  }

  if (!need.size) return

  const probes = [...need].map(([fontFamily, chars], index) => {
    const text = [...chars].join("")

    return {
      type: "text",
      id: `font-probe-${index}`,
      x: 0,
      y: index * 30,
      width: 20,
      height: 25,
      angle: 0,
      text,
      originalText: text,
      fontSize: 20,
      fontFamily,
      lineHeight: 1.25,
      textAlign: "left",
      verticalAlign: "top",
      containerId: null,
      autoResize: true,
      strokeColor: "#000000",
      backgroundColor: "transparent",
      fillStyle: "solid",
      strokeWidth: 1,
      strokeStyle: "solid",
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
    }
  })

  await exportToCanvas({
    elements: probes as unknown as ExcalidrawElement[],
    files: {},
    appState: { exportBackground: false },
  })

  for (const [family, chars] of need) {
    const have = loaded.get(family) ?? new Set<string>()

    chars.forEach((char) => have.add(char))
    loaded.set(family, have)
  }
}

type Skeleton = NonNullable<Parameters<typeof convertToExcalidrawElements>[0]>[number]

/**
 * Excalidraw's converter stops at the first piece it cannot make, and at a group that names a box it was not given.
 * One slip of an agent must not cost the person the rest of the board, so such a piece is left out.
 */
function convert(short: readonly SceneElement[]) {
  const make = (pieces: readonly SceneElement[]) => {
    const ids = new Set(pieces.map((item) => item.id))

    return convertToExcalidrawElements(
      pieces.map((item) =>
        Array.isArray(item.children) ? { ...item, children: item.children.filter((id) => ids.has(id)) } : item,
      ) as unknown as Skeleton[],
      { regenerateIds: false },
    )
  }

  try {
    return make(short)
  } catch {
    return make(
      short.filter((item) => {
        try {
          return make([item]).length > 0
        } catch {
          return false
        }
      }),
    )
  }
}

/** Makes the short pieces an agent wrote into full ones, with their own ids and with the fonts already loaded. */
export async function makeFull(short: readonly SceneElement[], loaded?: LoadedFonts) {
  if (!short.length) return []

  await loadFontsFor(short, loaded)

  // A label is a piece of its own. With a fixed id it stays the same piece each time a short file is read again, so
  // what the person did to its words is not lost and no old labels pile up.
  const named = short.map((item) =>
    item.label && typeof item.label === "object" ? { ...item, label: { id: `${item.id}-words`, ...item.label } } : item,
  )

  const full = convert(named)

  // Excalidraw puts an arrow into the group of either of its boxes and then cuts it off at the group's edge. An arrow
  // that leaves the group belongs to neither.
  const group = new Map(full.filter((item) => item.type !== "arrow").map((item) => [item.id, item.frameId]))
  const free = new Set<string>()

  for (const item of full) {
    if (item.type !== "arrow" || !item.frameId) continue

    if ([item.startBinding, item.endBinding].some((end) => end && group.get(end.elementId) !== item.frameId))
      free.add(item.id)
  }

  return full.map((item) =>
    free.has(item.id) || (item.type === "text" && item.containerId && free.has(item.containerId))
      ? { ...item, frameId: null }
      : item,
  )
}

/**
 * What an agent adds to a board that is already there takes hold of it, like something drawn by hand: an arrow holds
 * on to the boxes it names, and a group takes in the ones it lists.
 */
function hold(full: readonly SceneElement[], added: readonly SceneElement[], short: readonly SceneElement[]) {
  const boxes = new Map(
    full.filter((item) => item.type !== "arrow" && item.type !== "text").map((item) => [item.id, item]),
  )

  for (const wish of short) {
    if (wish.type === "frame" && Array.isArray(wish.children) && added.some((item) => item.id === wish.id)) {
      for (const item of full)
        if (wish.children.includes(item.id) || wish.children.includes(item.containerId)) item.frameId = wish.id
    }

    if (wish.type !== "arrow") continue
    const arrow = added.find((item) => item.id === wish.id)

    for (const [end, binding] of [
      ["start", "startBinding"],
      ["end", "endBinding"],
    ] as const) {
      const box = boxes.get(String((wish[end] as { id?: unknown } | undefined)?.id))

      if (!arrow || !box || arrow[binding]) continue
      arrow[binding] = { elementId: box.id, focus: 0, gap: 6 }
      box.boundElements = [...((box.boundElements as unknown[] | null) ?? []), { id: arrow.id, type: "arrow" }]
    }
  }
}

/**
 * Every piece of a file as Excalidraw needs it. A file is written by an agent or another program: short pieces are
 * made full, words are measured again in their own font, and what Excalidraw cannot draw is put right or left out by
 * its own repair, so that no file can take the board down.
 */
export async function makeReady(
  scene: Pick<Scene, "elements" | "short">,
  before: readonly SceneElement[] = [],
  loaded?: LoadedFonts,
): Promise<SceneElement[]> {
  const known = new Map(before.map((item) => [item.id, item]))
  const full = scene.elements.map((item) => ({ ...sameWords(item, known.get(item.id)) }) as SceneElement)
  const added = (await makeFull(scene.short, loaded)).map((item) => ({ ...item }) as unknown as SceneElement)

  hold(full, added, scene.short)
  await loadFontsFor(
    full.filter((item) => item.type === "text" && !item.isDeleted),
    loaded,
  )

  // Excalidraw raises the version of every piece it restores. A board compares versions to know which side of a merge
  // is newer, so a full piece keeps the version its file gave it; only short pieces, which have none, get a new one.
  const versions = new Map(
    full.flatMap((item) => (item.version === undefined ? [] : [[item.id, item.version] as const])),
  )

  const restore = (pieces: readonly SceneElement[]) =>
    (
      restoreElements(pieces as unknown as ExcalidrawElement[], null, {
        refreshDimensions: true,
        repairBindings: true,
      }) as unknown as SceneElement[]
    ).map((item) => {
      const version = versions.get(item.id)

      return version === undefined || version === item.version ? item : { ...item, version }
    })

  const pieces = [...full, ...added]

  try {
    return restore(pieces)
  } catch {
    // A full piece an agent hand-edited can be one Excalidraw cannot restore. One such piece must not take the whole
    // board down, so each is restored alone and only the ones that work are kept.
    return restore(
      pieces.filter((item) => {
        try {
          restore([item])

          return true
        } catch {
          return false
        }
      }),
    )
  }
}
