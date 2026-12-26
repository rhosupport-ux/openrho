const BEL = 0x07
const ESC = 0x1b
/** Longest start of an OSC that is kept: enough for its number and the word after it. */
const KEPT = 16

/** A notice for the person. `9;<number>;` is ConEmu's: progress, a folder and the like, never a notice. */
const notice = (start: string) => /^(777;notify;|99;|9;(?!\d+(;|$)))/.test(start)

/**
 * Listens to one terminal's output, piece by piece, and tells whether the program called the person: a bell, or a
 * notice by OSC 9, 99 or 777. The bell that ends a title or sits in a picture is not one. Works on bytes, so a letter of
 * more bytes never opens a sequence, and keeps no more than a few of them.
 */
export function makeRings() {
  let state: "text" | "escape" | "osc" | "string" = "text"
  let ending = false
  let start = ""

  return (data: Uint8Array) => {
    let rang = false
    const end = () => {
      if (state === "osc" && notice(start)) rang = true
      state = "text"
      ending = false
      start = ""
    }
    for (const byte of data) {
      if (state === "text") {
        if (byte === BEL) rang = true
        if (byte === ESC) state = "escape"
        continue
      }
      if (state === "escape") {
        // ] is OSC; P, X, ^ and _ are DCS, SOS, PM and APC.
        state =
          byte === 0x5d
            ? "osc"
            : byte === 0x50 || byte === 0x58 || byte === 0x5e || byte === 0x5f
              ? "string"
              : byte === ESC
                ? "escape"
                : "text"
        if (state === "text" && byte === BEL) rang = true
        continue
      }
      if (ending) {
        // ESC \ ends the string; ESC and anything else breaks it off and starts anew.
        if (byte === 0x5c) {
          end()
          continue
        }
        ending = false
        start = ""
        state = byte === 0x5d ? "osc" : "text"
        continue
      }
      if (byte === ESC) {
        ending = true
        continue
      }
      // CAN and SUB break any sequence off.
      if (byte === 0x18 || byte === 0x1a) {
        state = "text"
        start = ""
        continue
      }
      if (byte === BEL && state === "osc") {
        end()
        continue
      }
      if (state === "osc" && start.length < KEPT) start += String.fromCharCode(byte)
    }
    return rang
  }
}
