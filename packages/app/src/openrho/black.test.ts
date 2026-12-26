import { expect, test } from "bun:test"
import { Glob } from "bun"
import { BUTTONS, FIRST_LOOK, inkColour } from "./look/look"

const src = new URL("..", import.meta.url).pathname

const sheets = await Promise.all(
  [...new Glob("**/*.css").scanSync(src)].map(async (file) => ({
    file,
    css: (await Bun.file(`${src}${file}`).text()).replace(/\/\*[\s\S]*?\*\//g, ""),
  })),
)

const rules = sheets.flatMap(({ file, css }) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ file, selector: selector!.trim(), body: body! })),
)

test("Black comes first and is what a person starts with; Violet stays a color of its own", () => {
  expect(BUTTONS).toEqual(["black", "violet"])
  expect(FIRST_LOOK.buttons).toBe("black")
  expect(inkColour("violet")).toBe("var(--rb-ramp-4)")
})

// `--rb-focus` is a list of shadows: as an outline's color the browser drops the whole line, and the focus is unseen.
test("a focus outline has a color, so it is drawn", () => {
  expect(rules.filter(({ body }) => /outline[^;]*var\(--rb-focus\)|inset[^;]*var\(--rb-focus\)/.test(body))).toEqual([])
})

// Silver with a white word on it cannot be read: a label on a fill is always the house's.
test("nothing on a fill has a white of its own", () => {
  expect(
    rules.filter(({ body }) => /background(-color)?:\s*var\(--rb-fill\)/.test(body) && /[^-]color:\s*(#fff|white)/.test(body)),
  ).toEqual([])
})

// What is picked is a soft fill, never a ring (22 December).
test("a picked choice has no ring", () => {
  const ringed = rules.filter(
    ({ selector, body }) =>
      /aria-(checked|pressed|selected)="true"\]$|:has\(:checked\)$/.test(selector) &&
      /border-color:\s*var\(--rb-(accent|fill)\)|inset 0 0 0 [\d.]+px var\(--rb-accent\)/.test(body),
  )

  expect(ringed.map(({ file, selector }) => `${file} ${selector}`)).toEqual([])
})

// An app button that goes on wears the kit's metal, so its five states come from one place.
test("no button paints the fill's hover or press itself", () => {
  expect(rules.filter(({ body }) => /var\(--rb-fill-(hover|press)\)/.test(body)).map(({ file, selector }) => `${file} ${selector}`)).toEqual([])
})
