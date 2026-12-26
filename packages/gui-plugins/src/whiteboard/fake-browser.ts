/** What Excalidraw needs from a browser and the test's fake one lacks. Only the tests load this file. */
class QuietFont {
  status = "loaded"
  unicodeRange = "U+0-10FFFF"

  constructor(
    readonly family: string,
    readonly source: string,
  ) {}

  load() {
    return Promise.resolve(this)
  }
}

class QuietPath {
  addPath() {}
  arc() {}
  closePath() {}
  lineTo() {}
  moveTo() {}
  quadraticCurveTo() {}
  rect() {}
  roundRect() {}
}

Object.assign(globalThis, { FontFace: QuietFont, Path2D: QuietPath })

// The fake browser's own handle, which the page's types do not know.
const page = window as unknown as { happyDOM: { setURL(url: string): void } }

// Excalidraw builds the address of its fonts from the page's own.
page.happyDOM.setURL("http://localhost/")

if (!document.fonts)
  Object.defineProperty(document, "fonts", {
    value: {
      add() {},
      has: () => true,
      check: () => true,
      load: async () => [],
      addEventListener() {},
      removeEventListener() {},
    },
  })
