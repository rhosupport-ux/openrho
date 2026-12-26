// Shows one slide at a time, fitted to the window. Arrow keys, space, a click or a swipe move on. Printing gives one page
// per slide. The slides are the <section class="slide"> elements of <main class="deck" data-size="1280x720">.
;(() => {
  const deck = document.querySelector(".deck")
  const slides = [...deck.querySelectorAll(":scope > .slide")]
  const [width, height] = (deck.dataset.size || "1280x720").split("x").map(Number)
  const style = document.head.appendChild(document.createElement("style"))
  style.textContent = `@page{size:${width}px ${height}px;margin:0}`
  let at = Math.min(Math.max(Number(location.hash.slice(1)) || 1, 1), slides.length) - 1

  function fit() {
    const scale = Math.min(innerWidth / width, innerHeight / height)
    deck.style.transform = `translate(${(innerWidth - width * scale) / 2}px,${(innerHeight - height * scale) / 2}px) scale(${scale})`
  }
  function show(next) {
    at = Math.min(Math.max(next, 0), slides.length - 1)
    slides.forEach((slide, index) => slide.classList.toggle("shown", index === at))
    try {
      history.replaceState(null, "", `#${at + 1}`)
    } catch {}
  }

  const forward = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"]
  const back = ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]
  addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const to = forward.includes(event.key) ? at + 1 : back.includes(event.key) ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? slides.length - 1 : undefined
    if (to === undefined) return
    event.preventDefault()
    show(to)
  })
  let start
  addEventListener("pointerdown", (event) => (start = event.clientX))
  addEventListener("click", (event) => {
    if (event.target.closest("a,button,input,video,audio") || String(getSelection())) return
    const moved = event.clientX - (start ?? event.clientX)
    show(Math.abs(moved) > 40 ? at + (moved < 0 ? 1 : -1) : at + (event.clientX < innerWidth / 3 ? -1 : 1))
  })
  addEventListener("resize", fit)

  // Is something painted over this spot of the words? A thin veil (grain, a soft shade) hides nothing.
  function covered(x, y, words) {
    for (const over of document.elementsFromPoint(x, y)) {
      if (over.contains(words)) return false
      // Inside the same box, a drawing set behind the words with a negative z-index is under them.
      if (words.contains(over) && under(over, words)) continue
      if (/^(svg|text|tspan)$/.test(over.tagName)) continue
      if (over instanceof SVGElement) return true
      if (/^(IMG|CANVAS|VIDEO)$/.test(over.tagName) || filled(over)) return true
      // An empty frame covers only what its line runs through.
      const edge = over.getBoundingClientRect()
      const thick = parseFloat(getComputedStyle(over).borderTopWidth) * (edge.width / over.offsetWidth)
      if (thick && Math.min(x - edge.left, edge.right - x, y - edge.top, edge.bottom - y) < thick) return true
    }
    return false
  }
  function under(item, words) {
    for (let up = item; up && up !== words; up = up.parentElement) if (Number(getComputedStyle(up).zIndex) < 0) return true
    return false
  }
  function filled(box) {
    let [, , , alpha = 1] = getComputedStyle(box).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
    for (let up = box; up && up !== deck; up = up.parentElement) alpha *= Number(getComputedStyle(up).opacity)
    return alpha > 0.3
  }

  // Every word on a slide with the room its ink takes. The tail of a 7 can hang far below the line it stands on, and a
  // line of small letters is much lower than its font.
  const pen = document.createElement("canvas").getContext("2d")
  function wordsOn(slide) {
    const all = []
    const walk = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const node = walk.currentNode
      const parent = node.parentElement
      const text = node.textContent.trim().replace(/\s+/g, " ")
      if (!text || parent.closest("style,script")) continue
      const style = getComputedStyle(parent)
      const short = text.length > 40 ? text.slice(0, 40) + "..." : text
      pen.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      for (const match of node.textContent.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        const line = range.getClientRects()[0]
        if (!line || line.width < 1) continue
        const ink = pen.measureText(style.textTransform === "uppercase" ? match[0].toUpperCase() : match[0])
        const scale = line.height / (ink.fontBoundingBoxAscent + ink.fontBoundingBoxDescent)
        const base = line.top + ink.fontBoundingBoxAscent * scale
        const rect = { left: line.left, right: line.right, top: base - ink.actualBoundingBoxAscent * scale, bottom: base + ink.actualBoundingBoxDescent * scale }
        all.push({ word: match[0], text, short, node, parent, rect, size: parseFloat(style.fontSize) })
      }
    }
    return all
  }
  const across = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const down = (a, b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)

  // For whoever fills the slides in: what is wrong, slide by slide. An empty list means nothing was found.
  window.checkSlides = () => {
    const found = []
    const before = at
    const reach = document.head.appendChild(document.createElement("style"))
    reach.textContent = "*{pointer-events:auto!important}"
    slides.forEach((slide, index) => {
      show(index)
      const box = slide.getBoundingClientRect()
      const px = box.width / width
      const near = 3 * px
      const all = wordsOn(slide)
      // One fault is said once for each text, however many of its words have it.
      const said = new Set()
      const say = (text, about) => {
        const key = about && `${about.kind} ${all.findIndex((word) => word.node === about.node)}`
        if (key && said.has(key)) return
        said.add(key)
        found.push(`slide ${index + 1}: ${text}`)
      }
      const boxes = [...slide.querySelectorAll("*")].filter(
        (item) => !(item instanceof SVGElement) && item.textContent.trim() && getComputedStyle(item).display !== "inline" && (filled(item) || parseFloat(getComputedStyle(item).borderTopWidth) > 0),
      )
      for (const { word, text, short, node, parent, rect, size } of all) {
        const outside = (edge) => rect.left < edge.left - near || rect.right > edge.right + near || rect.top < edge.top - near || rect.bottom > edge.bottom + near
        if (text.length > 1 && size < 24 && !parent.closest("svg")) say(`"${short}" is ${Math.round(size)} px: too small to read from the back, use 24 or more`, { kind: "small", node })
        let frame = box
        for (let up = parent; up && up !== slide; up = up.parentElement)
          if (getComputedStyle(up).overflow !== "visible") {
            frame = up.getBoundingClientRect()
            break
          }
        if (outside(box) || outside(frame)) say(`"${short}" is cut off: use fewer words`, { kind: "cut", node })
        else if (Math.min(rect.left - box.left, box.right - rect.right, rect.top - box.top, box.bottom - rect.bottom) < 16 * px)
          say(`"${short}" is against the edge of the slide: keep it 56 px away`, { kind: "edge", node })
        if (/^[-–—·•]+$/.test(word) && !all.some((other) => other.word !== word && other.rect.right > other.rect.left && down(line(other), line({ rect })) > 0 && across(other.rect, rect) > -60 * px))
          say(`a "${word}" stands alone on a line, in or after "${short}"`, { kind: "alone", node })
        for (const item of boxes) {
          if (item.contains(parent)) continue
          const other = item.getBoundingClientRect()
          const inside = rect.left >= other.left - near && rect.right <= other.right + near && rect.top >= other.top - near && rect.bottom <= other.bottom + near
          if (!inside && across(rect, other) > near && down(rect, other) > near)
            say(`"${short}" runs over the edge of the box with "${item.textContent.trim().replace(/\s+/g, " ").slice(0, 40)}": move one of them`, { kind: "box", node })
        }
        const step = 4 * px
        let behind = false
        for (let x = rect.left + px; x < rect.right && !behind; x += step) for (let y = rect.top + px; y < rect.bottom && !behind; y += step) behind = covered(x, y, parent)
        if (behind) say(`"${short}" is partly behind something drawn over it: move one of them`, { kind: "behind", node })
      }
      all.forEach((a, i) =>
        all.slice(i + 1).forEach((b) => {
          if (a.node === b.node || across(a.rect, b.rect) <= near || down(a.rect, b.rect) <= near) return
          say(`"${a.short}" and "${b.short}" are on top of each other: move one, or use fewer words`, { kind: "over", node: a.node })
        }),
      )
      for (const blank of new Set(all.flatMap((word) => word.text.match(/\[[^\]]+\]/g) ?? []))) say(`${blank} is a blank: fill it in, or tell them`)
      if (!all.length) say("there are no words on it")
      for (const picture of slide.querySelectorAll("img")) if (!picture.naturalWidth) say(`the picture ${picture.getAttribute("src")} does not load`)
    })
    reach.remove()
    show(before)
    return found
  }
  // The middle of a word's line, for "is there anything beside it".
  const line = ({ rect }) => ({ top: (rect.top + rect.bottom) / 2 - 12, bottom: (rect.top + rect.bottom) / 2 + 12 })
  fit()
  show(at)
})()
