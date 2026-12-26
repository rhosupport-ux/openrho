import { createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createResizeObserver } from "@solid-primitives/resize-observer"
import {
  createFindHostRegistryState,
  INITIAL_FILE_FIND_STATE,
  selectShortcutHost,
  transitionFileFind,
  transitionFindHostRegistry,
  viewFileFind,
  type FileFindEffect,
  type FileFindEvent,
  type FileFindState,
  type FindHostRegistryEffect,
  type FindHostRegistryEvent,
} from "./file-find-machine"
import { findDiffSide } from "./diff-selection"
import { findInLines, lineKey, type FindLine, type FindMatch } from "./find-lines"

export type FindHost = {
  element: () => HTMLElement | undefined
  open: () => void
  close: () => void
  next: (dir: 1 | -1) => void
  isOpen: () => boolean
}

let registry = createFindHostRegistryState<FindHost>()

let installed = false

function dispatchRegistry(event: FindHostRegistryEvent<FindHost>) {
  const next = transitionFindHostRegistry(registry, event)
  registry = next.state
  next.effects.forEach(runRegistry)
}

function runRegistry(effect: FindHostRegistryEffect<FindHost>) {
  if (effect.type === "close-host") return effect.host.close()

  clearHighlightFind()
}

function isEditable(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false

  if (node.closest("[data-prevent-autofocus]")) return true

  if (node.isContentEditable) return true

  return /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(node.tagName)
}

function hostForNode(node: EventTarget | null) {
  if (!(node instanceof Node)) return

  for (const host of registry.hosts) {
    const el = host.element()

    if (el && el.isConnected && el.contains(node)) return host
  }
}

function onScreen(host: FindHost) {
  const rect = host.element()?.getBoundingClientRect()

  return !!rect && rect.width > 0 && rect.right > 0 && rect.left < window.innerWidth
}

/**
 * Runs when the view is no longer on screen, as behind a closed side panel. A find bar hangs in the window and not in
 * its view, so it would stay over the chat and keep the keys.
 */
export function onceGone(view: Element, run: () => void) {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.at(-1)?.isIntersecting) run()
  })
  observer.observe(view)
  onCleanup(() => observer.disconnect())
}

function installShortcuts() {
  if (installed) return

  if (typeof window === "undefined") return
  installed = true

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.defaultPrevented) return

      if (isEditable(event.target)) return

      const mod = event.metaKey || event.ctrlKey

      if (!mod) return

      const key = event.key.toLowerCase()

      if (key !== "f" && key !== "g") return

      const host = selectShortcutHost(
        registry,
        key,
        () => hostForNode(document.activeElement) ?? hostForNode(event.target),
        onScreen,
      )

      if (!host) return
      event.preventDefault()
      event.stopPropagation()

      if (key === "g") return host.next(event.shiftKey ? -1 : 1)
      host.open()
    },
    { capture: true },
  )
}

function clearHighlightFind() {
  const api = globalThis.CSS?.highlights

  if (!api) return
  api.delete("openrho-find")
  api.delete("openrho-find-current")
}

function supportsHighlights() {
  return "Highlight" in globalThis && !!globalThis.CSS?.highlights
}

function scrollParent(el: HTMLElement): HTMLElement | undefined {
  let parent = el.parentElement

  while (parent) {
    const style = getComputedStyle(parent)

    if (style.overflowY === "auto" || style.overflowY === "scroll") return parent
    parent = parent.parentElement
  }
}

type CreateFileFindOptions = {
  wrapper: () => HTMLElement | undefined
  overlay: () => HTMLDivElement | undefined
  getRoot: () => ShadowRoot | undefined
  /** Every line of the text, for a view that draws only the rows near the window; undefined when all rows are drawn. */
  lines: () => readonly FindLine[] | undefined
  /** Scrolls a line whose row is not drawn into the window. */
  reveal: (at: FindLine) => void
}

// How long a revealed line may take to be drawn; a later scroll is the reader's own.
const REVEAL_MS = 1000

export function createFileFind(opts: CreateFileFindOptions) {
  let input: HTMLInputElement | undefined
  let focusFrame: number | undefined
  let overlayFrame: number | undefined
  let posFrame: number | undefined
  let rowsFrame: number | undefined
  let revealing: { match: FindMatch; until: number } | undefined
  let current: FileFindState<FindMatch> = INITIAL_FILE_FIND_STATE
  const queue: FileFindEvent<FindMatch>[] = []
  const [state, setState] = createSignal(current)
  const [overlayScroll, setOverlayScroll] = createSignal<HTMLElement[]>([])

  const view = createMemo(() => viewFileFind(state()))
  const open = createMemo(() => view().open)
  const query = createMemo(() => view().query)
  const index = createMemo(() => view().index)
  const count = createMemo(() => view().count)
  const pos = createMemo(() => view().pos)

  const dispatch = (event: FileFindEvent<FindMatch>) => {
    queue.push(event)

    // Effects dispatch scan results and highlight fallbacks while they run; the outer loop drains them next.
    if (queue.length > 1) return

    while (queue.length > 0) {
      try {
        const next = transitionFileFind(current, queue[0]!)

        if (next.state !== current) {
          current = next.state
          setState(current)
        }

        next.effects.forEach(run)
      } catch (error) {
        console.error("File find transition failed", error)
      } finally {
        queue.shift()
      }
    }
  }

  const run = (effect: FileFindEffect<FindMatch>) => {
    try {
      perform(effect)
    } catch (error) {
      console.error("File find effect failed", error)
    }
  }

  const perform = (effect: FileFindEffect<FindMatch>) => {
    if (effect.type === "activate-host") return dispatchRegistry({ type: "host.activated", host })

    if (effect.type === "deactivate-host") return dispatchRegistry({ type: "host.deactivated", host })

    if (effect.type === "unregister-host") return dispatchRegistry({ type: "host.unregistered", host })

    if (effect.type === "schedule-focus") {
      focusFrame = requestAnimationFrame(() => {
        focusFrame = undefined
        dispatch({ type: "focus.frame", attempt: effect.attempt })
      })

      return
    }

    if (effect.type === "cancel-focus") return cancelFocus()

    if (effect.type === "cancel-frames") {
      cancelFocus()
      cancelOverlay()

      if (posFrame !== undefined) cancelAnimationFrame(posFrame)
      posFrame = undefined

      if (rowsFrame !== undefined) cancelAnimationFrame(rowsFrame)
      rowsFrame = undefined
      revealing = undefined

      return
    }

    if (effect.type === "focus-input") {
      input?.focus()
      input?.select()

      return
    }

    if (effect.type === "scan") {
      const root = opts.getRoot()

      // Without drawn rows there is nothing to search; the viewer refreshes find once its rows mount.
      if (!root) return

      dispatch({
        type: "matches.measured",
        attempt: effect.attempt,
        matches: search(root, effect.query),
        cursor: effect.cursor,
        scroll: effect.scroll,
        preferredRenderer: supportsHighlights() ? "highlights" : "overlay",
      })

      return
    }

    if (effect.type === "render-marks") {
      if (effect.renderer === "highlights") {
        clearOverlay()
        setOverlayScroll([])

        if (!setHighlights(drawn(effect.matches), effect.matches[effect.index]))
          dispatch({ type: "highlights.failed", attempt: effect.attempt })

        return
      }

      clearHighlightFind()
      syncOverlayScroll()
      scheduleOverlay()

      return
    }

    if (effect.type === "clear-marks") {
      clearHighlightFind()
      clearOverlay()
      setOverlayScroll([])

      return
    }

    scrollToMatch(effect.match)
  }

  const cancelFocus = () => {
    if (focusFrame !== undefined) cancelAnimationFrame(focusFrame)
    focusFrame = undefined
  }

  const cancelOverlay = () => {
    if (overlayFrame !== undefined) cancelAnimationFrame(overlayFrame)
    overlayFrame = undefined
  }

  const clearOverlay = () => {
    // Cancel first: the overlay element is gone once the viewer unmounts, but its frame is not.
    cancelOverlay()
    const el = opts.overlay()

    if (!el) return
    el.innerHTML = ""
  }

  const renderOverlay = () => {
    const wrapper = opts.wrapper()
    const overlay = opts.overlay()

    if (!wrapper || !overlay) return

    clearOverlay()

    if (current.status !== "open" || current.renderer !== "overlay" || current.matches.length === 0) return

    const base = wrapper.getBoundingClientRect()
    const frag = document.createDocumentFragment()

    const chosen = current.matches[current.index]

    for (const [match, range] of drawn(current.matches)) {
      const active = match === chosen

      for (const rect of Array.from(range.getClientRects())) {
        if (!rect.width || !rect.height) continue

        const mark = document.createElement("div")
        mark.style.position = "absolute"
        mark.style.left = `${Math.round(rect.left - base.left)}px`
        mark.style.top = `${Math.round(rect.top - base.top)}px`
        mark.style.width = `${Math.round(rect.width)}px`
        mark.style.height = `${Math.round(rect.height)}px`
        mark.style.borderRadius = "2px"
        mark.style.backgroundColor = active ? "var(--surface-warning-strong)" : "var(--surface-warning-base)"
        mark.style.opacity = active ? "0.55" : "0.35"

        if (active) mark.style.boxShadow = "inset 0 0 0 1px var(--v2-state-border-warning)"
        frag.appendChild(mark)
      }
    }

    overlay.appendChild(frag)
  }

  function scheduleOverlay() {
    if (current.status !== "open" || current.renderer !== "overlay") return

    if (overlayFrame !== undefined) return

    overlayFrame = requestAnimationFrame(() => {
      overlayFrame = undefined
      renderOverlay()
    })
  }

  const syncOverlayScroll = () => {
    const root = opts.getRoot()

    const next = root
      ? Array.from(root.querySelectorAll("[data-code]")).filter(
          (node): node is HTMLElement => node instanceof HTMLElement,
        )
      : []

    const previous = overlayScroll()

    if (next.length === previous.length && next.every((el, i) => el === previous[i])) return

    setOverlayScroll(next)
  }

  const positionBar = () => {
    if (typeof window === "undefined") return
    const wrapper = opts.wrapper()

    if (!wrapper) return

    const root = scrollParent(wrapper) ?? wrapper
    const rect = root.getBoundingClientRect()
    const title = parseFloat(getComputedStyle(root).getPropertyValue("--session-title-height"))
    const header = Number.isNaN(title) ? 0 : title

    dispatch({
      type: "position.updated",
      pos: {
        top: Math.round(rect.top) + header - 4,
        right: Math.round(window.innerWidth - rect.right) + 8,
      },
    })
  }

  const rows = (root: ShadowRoot) =>
    Array.from(root.querySelectorAll("[data-content] [data-line], [data-column-content]")).filter(
      (node): node is HTMLElement => node instanceof HTMLElement,
    )

  const search = (root: ShadowRoot, value: string): FindMatch[] => {
    const lines = opts.lines()

    if (lines) return findInLines(lines, value)
    const needle = value.toLowerCase()

    return rows(root).flatMap((row) => {
      const hay = row.textContent?.toLowerCase() ?? ""
      const spots: number[] = []

      for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) spots.push(at)

      return rangesIn(
        row,
        spots.map((start) => ({ start, end: start + needle.length })),
      ).map((range) => ({ range }))
    })
  }

  /** The matches whose rows are drawn, each with its place in the page. */
  const drawn = (matches: readonly FindMatch[]) => {
    const found = new Map<FindMatch, Range>()
    const root = opts.getRoot()
    const inLines = new Map<string, Extract<FindMatch, { at: FindLine }>[]>()

    for (const match of matches) {
      if ("range" in match) {
        found.set(match, match.range)
        continue
      }

      const key = lineKey(match.at)
      const line = inLines.get(key)

      if (line) line.push(match)
      else inLines.set(key, [match])
    }

    if (!root || inLines.size === 0) return found

    for (const row of rows(root)) {
      const line = Number(row.dataset.line)
      const spots = inLines.get(lineKey({ line, side: findDiffSide(row) }))

      if (spots) rangesIn(row, spots).forEach((range, index) => found.set(spots[index]!, range))
    }

    return found
  }

  const rangesIn = (row: HTMLElement, spots: readonly { start: number; end: number }[]) => {
    if (spots.length === 0) return []
    const nodes: Text[] = []
    const ends: number[] = []
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode()
    let pos = 0

    while (node) {
      if (node instanceof Text) {
        pos += node.data.length
        nodes.push(node)
        ends.push(pos)
      }

      node = walker.nextNode()
    }

    if (nodes.length === 0) return []

    const locate = (offset: number) => {
      let lo = 0
      let hi = ends.length - 1

      while (lo < hi) {
        const mid = (lo + hi) >> 1

        if (ends[mid] >= offset) hi = mid
        else lo = mid + 1
      }

      const prev = lo === 0 ? 0 : ends[lo - 1]

      return { node: nodes[lo], offset: offset - prev }
    }

    return spots.map((spot) => {
      const start = locate(spot.start)
      const end = locate(spot.end)
      const range = document.createRange()
      range.setStart(start.node, Math.min(start.offset, start.node.length))
      range.setEnd(end.node, Math.min(end.offset, end.node.length))

      return range
    })
  }

  const scrollToMatch = (match: FindMatch) => {
    revealing = undefined
    const range = drawn([match]).get(match)

    if (!range) {
      if (!("at" in match)) return
      // Heights of rows never drawn are estimates, so the row is centred once more when it is there (rows.changed).
      revealing = { match, until: performance.now() + REVEAL_MS }

      return opts.reveal(match.at)
    }

    const start = range.startContainer
    const el = start instanceof Element ? start : start.parentElement
    el?.scrollIntoView({ block: "center", inline: "center" })
  }

  const setHighlights = (ranges: ReadonlyMap<FindMatch, Range>, chosen: FindMatch | undefined) => {
    const api = globalThis.CSS?.highlights

    if (!api || !("Highlight" in globalThis)) return false

    api.delete("openrho-find")
    api.delete("openrho-find-current")

    const active = chosen && ranges.get(chosen)

    if (active) api.set("openrho-find-current", new Highlight(active))

    const rest = Array.from(ranges.values()).filter((range) => range !== active)

    if (rest.length > 0) api.set("openrho-find", new Highlight(...rest))

    return true
  }

  // A view that draws only the rows near the window draws others as it scrolls; their marks follow.
  const rowsWatch = new MutationObserver(() => {
    if (rowsFrame !== undefined || current.status !== "open") return
    const first = current.matches[0]

    // Only a match that knows its line, and not its row, needs a look at the rows drawn now.
    if (!first || !("at" in first)) return
    rowsFrame = requestAnimationFrame(() => {
      rowsFrame = undefined
      dispatch({ type: "rows.changed" })

      if (!revealing) return

      if (performance.now() > revealing.until) return (revealing = undefined)

      if (drawn([revealing.match]).size > 0) scrollToMatch(revealing.match)
    })
  })

  let watched: ShadowRoot | undefined

  /** A view that is built again under an open find bar, as a changed diff is, draws its rows in a new root. */
  const watchRows = () => {
    const root = opts.getRoot()

    if (root === watched) return
    unwatchRows()

    if (!root) return
    watched = root
    rowsWatch.observe(root, { childList: true, subtree: true })
  }

  const unwatchRows = () => {
    rowsWatch.disconnect()
    watched = undefined
  }

  const focus = () =>
    dispatch({ type: "open.requested", preferredRenderer: supportsHighlights() ? "highlights" : "overlay" })

  const close = () => dispatch({ type: "close.requested" })

  const next = (dir: 1 | -1) =>
    dispatch({
      type: "next.requested",
      dir,
      stale:
        current.status === "open" &&
        current.matches.some((match) => "range" in match && !match.range.startContainer.isConnected),
    })

  const host: FindHost = {
    element: opts.wrapper,
    isOpen: () => current.status === "open",
    next,
    open: focus,
    close,
  }

  createEffect(() => {
    for (const el of overlayScroll()) makeEventListener(el, "scroll", scheduleOverlay, { passive: true })
  })

  createEffect(() => {
    if (open()) watchRows()
    else unwatchRows()
  })

  onCleanup(unwatchRows)

  onMount(() => {
    installShortcuts()
    dispatchRegistry({ type: "host.registered", host })
  })

  createEffect(() => {
    if (!open()) return

    const update = () => {
      posFrame = undefined
      positionBar()
    }

    posFrame = requestAnimationFrame(update)
    makeEventListener(window, "resize", positionBar, { passive: true })

    const wrapper = opts.wrapper()

    if (!wrapper) return
    const root = scrollParent(wrapper) ?? wrapper
    createResizeObserver(root, positionBar)
    onceGone(root, close)
  })

  onCleanup(() => dispatch({ type: "disposed" }))

  return {
    open,
    query,
    count,
    index,
    pos,
    setInput: (el: HTMLInputElement) => {
      input = el
    },
    setQuery: (value: string) => dispatch({ type: "query.changed", query: value }),
    focus,
    close,
    next,
    refresh: (args?: { reset?: boolean; scroll?: boolean }) => {
      if (current.status === "open") watchRows()
      dispatch({ type: "refresh.requested", reset: !!args?.reset, scroll: !!args?.scroll })
    },
    onPointerDown: () => {
      dispatchRegistry({ type: "host.preferred", host })
      opts.wrapper()?.focus({ preventScroll: true })
    },
    onFocus: () => dispatchRegistry({ type: "host.preferred", host }),
    onInputKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close()

        return
      }

      const step = event.key === "Enter" || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g")

      if (!step) return
      event.preventDefault()
      next(event.shiftKey ? -1 : 1)
    },
  }
}
