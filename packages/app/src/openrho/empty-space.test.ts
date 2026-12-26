import { afterEach, describe, expect, test } from "bun:test"
import { onEmptySpace } from "./empty-space"

afterEach(() => {
  document.body.innerHTML = ""
  document.getSelection()?.removeAllRanges()
})

/** Whether a right click on what `#at` marks is one on empty space. */
const at = (html: string) => {
  document.body.innerHTML = `<div id="area">${html}</div>`
  let answer: boolean | undefined
  const area = document.getElementById("area")!
  area.addEventListener("contextmenu", (event) => (answer = onEmptySpace(event)), { once: true })
  document.getElementById("at")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))

  return answer
}

describe("a right click on empty space", () => {
  test("the bare ground of a page is empty", () => {
    expect(at(`<main><div id="at"><p>Words</p></div></main>`)).toBe(true)
  })

  test("words, links, fields, pictures and code keep their own menu", () => {
    const own = [
      `<p id="at">Words</p>`,
      `<a href="#"><span id="at"></span></a>`,
      `<button><span id="at"></span></button>`,
      `<textarea id="at"></textarea>`,
      `<input id="at">`,
      `<div contenteditable="true"><p id="at"></p></div>`,
      `<img id="at">`,
      `<canvas id="at"></canvas>`,
      `<pre><span id="at"></span></pre>`,
      `<div role="dialog"><div id="at"></div></div>`,
      `<div role="menu"><div id="at"></div></div>`,
      `<div class="openrho-chat-row"><div id="at"></div></div>`,
    ]

    expect(own.filter((html) => at(html))).toEqual([])
  })

  test("a part that opened a menu of its own keeps it", () => {
    document.body.innerHTML = `<div id="at"></div>`
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    event.preventDefault()
    document.getElementById("at")!.dispatchEvent(event)
    expect(onEmptySpace(event)).toBe(false)
  })

  test("with words marked, the menu that copies them stays", () => {
    document.body.innerHTML = `<p id="words">Copy me</p><div id="at"></div>`
    document.getSelection()!.selectAllChildren(document.getElementById("words")!)
    let answer: boolean | undefined
    document.body.addEventListener("contextmenu", (event) => (answer = onEmptySpace(event)), { once: true })
    document.getElementById("at")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    expect(answer).toBe(false)
  })
})
