import { afterEach, describe, expect, test } from "bun:test"
import { createHash, randomBytes } from "node:crypto"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as KeyDoor from "../src/rho/key-door"

const MINUTE = 60_000
const start = 1_800_000_000_000

const homes: string[] = []
afterEach(() => Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true }))))

async function computer(now = { at: start }) {
  const home = await mkdtemp(join(tmpdir(), "rho-key-door-"))
  homes.push(home)
  const server = () => KeyDoor.makeDoor({ home, now: () => now.at })
  return { now, home, server, door: server() }
}

/** The phone's half of the first time, as the iPhone app does it. */
function phone(keys = KeyDoor.newKeys(), nonce = randomBytes(32).toString("base64url")) {
  return {
    keys,
    hello: { phoneKey: keys.publicKey, phoneNonce: nonce, name: "iPhone" },
    digits(commitment: string, reveal: KeyDoor.Reveal) {
      if (KeyDoor.commit(reveal.computerKey, reveal.computerNonce) !== commitment)
        throw new Error("The computer changed its mind")
      return KeyDoor.digits({ ...reveal, phoneKey: keys.publicKey, phoneNonce: nonce })
    },
    /** What the person must read on the computer before this phone keeps the computer's key. */
    answer: (reveal: KeyDoor.Reveal) => KeyDoor.answer({ ...reveal, phoneKey: keys.publicKey, phoneNonce: nonce }),
  }
}

const wrong = (digits: string) => (digits === "000000" ? "000001" : "000000")

async function paired() {
  const home = await computer()
  const mine = phone()
  await home.door.open()
  const { commitment } = home.door.start()!
  const reveal = (await home.door.offer(mine.hello))!
  const digits = mine.digits(commitment, reveal)
  expect(mine.answer(reveal)).toMatch(/^\d{4}$/)
  expect(await home.door.type(digits)).toEqual({ result: "allowed", name: "iPhone", answer: mine.answer(reveal) })
  return { ...home, phone: mine }
}

describe("the first time", () => {
  test("the digits the phone shows, typed on the computer, let that phone in", async () => {
    const { door, phone } = await paired()
    expect(door.phones()).toEqual([{ key: phone.keys.publicKey, name: "iPhone", added: start }])
  })

  test("three wrong tries end it, and the right digits no longer work", async () => {
    const { door } = await computer()
    const mine = phone()
    await door.open()
    const { commitment } = door.start()!
    const digits = mine.digits(commitment, (await door.offer(mine.hello))!)
    expect(await door.type(wrong(digits))).toMatchObject({ result: "wrong" })
    expect(await door.type(wrong(digits))).toMatchObject({ result: "wrong" })
    expect(await door.type(wrong(digits))).toMatchObject({ result: "over" })
    expect(await door.type(digits)).toMatchObject({ result: "over" })
    expect(door.phones()).toEqual([])
    // Starting over is the person's to do, at the computer, and it has new values.
    expect(door.start()).toBeUndefined()
    await door.open()
    expect(door.start()!.commitment).not.toBe(commitment)
  })

  test("the window sees who waits and how many tries are left", async () => {
    const { door, now } = await computer()
    expect(door.state()).toEqual({ open: false, phones: expect.any(Array) })
    await door.open()
    expect(door.state()).toMatchObject({ open: true, until: start + 5 * MINUTE, left: 3, phone: undefined })
    const mine = phone()
    const { commitment } = door.start()!
    const digits = mine.digits(commitment, (await door.offer(mine.hello))!)
    await door.type(wrong(digits))
    expect(door.state()).toMatchObject({ left: 2, phone: "iPhone" })
    await door.type(digits)
    // The person still has to type the four digits on the phone.
    expect(door.state()).toMatchObject({ open: false, added: "iPhone", done: false })
    now.at += 5 * MINUTE
    expect(door.state()).toEqual({ open: false, phones: expect.any(Array) })
  })

  test("nothing starts while the door is closed, and it closes after five minutes", async () => {
    const { door, now } = await computer()
    expect(door.start()).toBeUndefined()
    await door.open()
    const mine = phone()
    const { commitment } = door.start()!
    const digits = mine.digits(commitment, (await door.offer(mine.hello))!)
    now.at += 5 * MINUTE + 1
    expect(await door.type(digits)).toMatchObject({ result: "over" })
    expect(door.start()).toBeUndefined()
    expect(door.phones()).toEqual([])
  })

  test("a cloud can't restart it to win back the tries", async () => {
    const { door } = await computer()
    const mine = phone()
    await door.open()
    const { commitment } = door.start()!
    const digits = mine.digits(commitment, (await door.offer(mine.hello))!)
    expect(await door.type(wrong(digits))).toMatchObject({ result: "wrong" })
    expect(door.start()).toBeUndefined()
    expect(await door.offer(phone().hello)).toBeUndefined()
    expect(await door.type(wrong(digits))).toMatchObject({ result: "wrong" })
    expect(await door.type(wrong(digits))).toMatchObject({ result: "over" })
  })

  test("the computer shows its random value to one phone only", async () => {
    const { door } = await computer()
    await door.open()
    door.start()
    expect(await door.offer(phone().hello)).toBeDefined()
    expect(await door.offer(phone().hello)).toBeUndefined()
  })

  test("a phone that sends a malformed key or value is refused before anything is shown", async () => {
    const { door } = await computer()
    await door.open()
    door.start()
    expect(await door.offer({ ...phone().hello, phoneKey: "short" })).toBeUndefined()
    expect(await door.offer({ ...phone().hello, phoneNonce: Buffer.alloc(31).toString("base64url") })).toBeUndefined()
    expect(await door.offer({ ...phone().hello, phoneKey: Buffer.alloc(32).toString("base64url") })).toBeUndefined()
    expect(await door.offer(phone().hello)).toBeDefined()
  })
})

/**
 * The lying cloud. It sits between the two, gives the phone a computer key of its own, and gives the computer a phone
 * key of its own. It wins when the digits the phone shows are the ones the computer waits for.
 */
/** What the phone's own scanner read off the computer's screen, and what the phone makes of it. */
function scan(link: string, keys = KeyDoor.newKeys()) {
  const read = KeyDoor.scanned(link)!
  const hello = { phoneKey: keys.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "iPhone" }
  return {
    keys,
    read,
    hello: { ...hello, proof: KeyDoor.scanProof(read, hello) },
    back: KeyDoor.scanAnswer(read, hello),
  }
}

describe("a QR code", () => {
  test("lets the phone in and proves the computer to it, with nothing typed", async () => {
    const { door } = await computer()
    expect(door.state()).toEqual({ open: false, phones: expect.any(Array) })
    await door.open()
    const phone = scan(door.state().link!)
    const reveal = (await door.offer(phone.hello))!
    expect(reveal).toMatchObject({ computerKey: phone.read.computerKey, proof: phone.back })
    expect(door.phones()).toMatchObject([{ key: phone.keys.publicKey, name: "iPhone" }])
    // The window names the phone, and celebrates once that phone has made its first sealed request.
    expect(door.state()).toMatchObject({ open: false, added: "iPhone", done: false })
    await door.arrived(KeyDoor.newKeys().publicKey)
    expect(door.state()).toMatchObject({ done: false })
    await door.arrived(phone.keys.publicKey)
    expect(door.state()).toMatchObject({ open: false, added: "iPhone", done: true })
    expect(
      door.unseal(
        KeyDoor.seal(
          phone.keys,
          { ...door.lock()!, computerKey: phone.read.computerKey },
          { action: "add", provider: "openai", text: "sk-x" },
        ),
      ),
    ).toMatchObject({ text: "sk-x" })
  })

  test("works once, for two minutes, and only while the door is open", async () => {
    const { door, now } = await computer()
    await door.open()
    const link = door.state().link!
    expect(await door.offer(scan(link).hello)).toBeDefined()
    expect(await door.offer(scan(link).hello)).toBeUndefined()

    await door.open()
    const late = door.state().link!
    expect(late).not.toBe(link)
    now.at += 2 * MINUTE + 1
    expect(door.state()).toMatchObject({ open: true })
    expect(door.state().link).toBeUndefined()
    expect(await door.offer(scan(late).hello)).toBeUndefined()
    // The digits have their five minutes.
    expect(door.start()).toBeDefined()

    await door.open()
    const closed = door.state().link!
    await door.close()
    expect(await door.offer(scan(closed).hello)).toBeUndefined()
    expect(door.phones()).toHaveLength(1)
  })

  test("a cloud in the middle can't use it, change it or say yes for the computer", async () => {
    const { door } = await computer()
    const cloud = KeyDoor.newKeys()
    await door.open()
    const phone = scan(door.state().link!)
    // It sees the phone's message. Its own key, or another name, with that proof is refused, and spends nothing.
    expect(await door.offer({ ...phone.hello, phoneKey: cloud.publicKey })).toBeUndefined()
    expect(await door.offer({ ...phone.hello, name: "Sam’s iPhone" })).toBeUndefined()
    expect(await door.offer({ ...phone.hello, proof: randomBytes(32).toString("base64url") })).toBeUndefined()
    expect(door.phones()).toEqual([])
    // What it can send the phone itself, the phone's own proof included, is not the answer the phone waits for.
    expect(phone.hello.proof).not.toBe(phone.back)
    const guess = { ...phone.read, secret: randomBytes(32).toString("base64url") }
    expect(KeyDoor.scanAnswer(guess, phone.hello)).not.toBe(phone.back)
    // Nor can it use up the code by taking the one place for digits first.
    expect(
      await door.offer({ phoneKey: cloud.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "x" }),
    ).toBeDefined()
    expect((await door.offer(phone.hello))!.proof).toBe(phone.back)
    expect(door.phones().map((item) => item.key)).toEqual([phone.keys.publicKey])
  })

  test("reads only its own kind of link", () => {
    const good = { k: KeyDoor.newKeys().publicKey, s: randomBytes(32).toString("base64url") }
    expect(KeyDoor.scanned(`openrho://door?k=${good.k}&s=${good.s}`)).toEqual({ computerKey: good.k, secret: good.s })
    for (const bad of [
      "",
      "https://openrho.example/door",
      `openrho://pair?k=${good.k}&s=${good.s}`,
      `openrho://door?k=${good.k}`,
      `openrho://door?k=${good.k}&s=short`,
    ])
      expect(KeyDoor.scanned(bad)).toBeUndefined()
  })
})

describe("a cloud in the middle", () => {
  test("cannot steer the digits: it is bound to its values before it learns the other side's", async () => {
    const { door } = await computer()
    const mine = phone()
    const cloud = KeyDoor.newKeys()
    await door.open()
    const real = door.start()!

    // It must commit to the phone before the phone sends anything...
    const promised = { computerKey: cloud.publicKey, computerNonce: randomBytes(32).toString("base64url") }
    const shown = mine.digits(KeyDoor.commit(promised.computerKey, promised.computerNonce), promised)

    // ...and must hand the computer its phone key before the computer shows its random value. What it holds then,
    // the commitment, tells it nothing: every guess it makes about the digits is blind.
    expect(Object.keys(real)).toEqual(["commitment"])
    const forged = { phoneKey: cloud.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "iPhone" }
    const reveal = (await door.offer(forged))!
    const expected = KeyDoor.digits({ ...reveal, phoneKey: forged.phoneKey, phoneNonce: forged.phoneNonce })

    // Now that it could compute a match by trying values, the computer takes no second offer...
    let grinded = forged
    for (let i = 0; i < 50_000; i++) {
      const phoneNonce = createHash("sha256").update(`${i}`).digest("base64url")
      if (KeyDoor.digits({ ...reveal, phoneKey: cloud.publicKey, phoneNonce }).slice(0, 3) === shown.slice(0, 3)) {
        grinded = { ...forged, phoneNonce }
        break
      }
    }
    expect(grinded).not.toBe(forged)
    expect(await door.offer(grinded)).toBeUndefined()

    // ...and the person types what the phone shows, which is not what the computer waits for.
    if (shown !== expected) expect(await door.type(shown)).toMatchObject({ result: "wrong" })
    if (shown !== expected) expect(door.phones()).toEqual([])
  })

  test("cannot swap its own value after the phone answered: the phone checks the commitment", async () => {
    const cloud = KeyDoor.newKeys()
    const mine = phone()
    const promised = KeyDoor.commit(cloud.publicKey, randomBytes(32).toString("base64url"))
    expect(() =>
      mine.digits(promised, { computerKey: cloud.publicKey, computerNonce: randomBytes(32).toString("base64url") }),
    ).toThrow()
    const other = KeyDoor.newKeys()
    const nonce = randomBytes(32).toString("base64url")
    expect(() =>
      mine.digits(KeyDoor.commit(cloud.publicKey, nonce), { computerKey: other.publicKey, computerNonce: nonce }),
    ).toThrow()
  })

  test("cannot tell the phone that it was let in: only the computer's screen has the phone's answer", async () => {
    const { door } = await computer()
    const mine = phone()
    const cloud = KeyDoor.newKeys()
    await door.open()
    const promised = { computerKey: cloud.publicKey, computerNonce: randomBytes(32).toString("base64url") }
    const shown = mine.digits(KeyDoor.commit(promised.computerKey, promised.computerNonce), promised)
    const forged = { phoneKey: cloud.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "iPhone" }
    const reveal = (await door.offer(forged))!
    // Between the phone and itself the cloud can say "you are in". The computer shows no answer for wrong digits...
    const typed = await door.type(shown === KeyDoor.digits({ ...reveal, ...forged }) ? wrong(shown) : shown)
    expect(typed).toEqual({ result: "wrong", left: 2 })
    expect(JSON.stringify([typed, door.state(), door.lock() ?? null])).not.toContain("answer")
    // ...and the answer belongs to one exact pair of keys and values, and never repeats the digits.
    const honest = { ...reveal, phoneKey: mine.keys.publicKey, phoneNonce: mine.hello.phoneNonce }
    const answers = new Set([mine.answer(promised), KeyDoor.answer({ ...reveal, ...forged }), KeyDoor.answer(honest)])
    expect(answers.size).toBeGreaterThan(1)
    let same = 0
    for (let i = 0; i < 300; i++) {
      const phoneNonce = createHash("sha256").update(`${i}`).digest("base64url")
      const all = { ...honest, phoneNonce }
      if (KeyDoor.digits(all).includes(KeyDoor.answer(all))) same++
    }
    expect(same).toBeLessThan(4)
  })

  test("matches no more often than chance over many tries", async () => {
    let matches = 0
    for (let i = 0; i < 200; i++) {
      const home = await computer()
      const mine = phone()
      const cloud = KeyDoor.newKeys()
      await home.door.open()
      home.door.start()
      const promised = { computerKey: cloud.publicKey, computerNonce: randomBytes(32).toString("base64url") }
      const shown = mine.digits(KeyDoor.commit(promised.computerKey, promised.computerNonce), promised)
      await home.door.offer({
        phoneKey: cloud.publicKey,
        phoneNonce: randomBytes(32).toString("base64url"),
        name: "iPhone",
      })
      if ((await home.door.type(shown)).result === "allowed") matches++
    }
    // One in a million each: even one match in 200 would be a 1 in 5,000 surprise.
    expect(matches).toBe(0)
  }, 60_000)
})

describe("a sealed key", () => {
  const add = { action: "add", provider: "openai", text: "sk-test-not-a-key" } as const

  test("opens on the computer it was sealed for, once", async () => {
    const { door, phone } = await paired()
    const box = KeyDoor.seal(phone.keys, door.lock()!, add)
    expect(JSON.stringify(box)).not.toContain(add.text)
    expect(door.unseal(box)).toMatchObject(add)
    expect(door.unseal(box)).toBeUndefined()
  })

  test("from a phone taken off the list is refused", async () => {
    const { door, phone } = await paired()
    const box = KeyDoor.seal(phone.keys, door.lock()!, add)
    await door.remove(phone.keys.publicKey)
    expect(door.unseal(box)).toBeUndefined()
  })

  test("from a phone that was never let in is refused", async () => {
    const { door } = await paired()
    expect(door.unseal(KeyDoor.seal(KeyDoor.newKeys(), door.lock()!, add))).toBeUndefined()
  })

  test("the cloud can't make one that passes as the phone", async () => {
    const { door, phone } = await paired()
    const forged = KeyDoor.seal(KeyDoor.newKeys(), door.lock()!, { ...add, text: "sk-the-clouds-own" })
    expect(door.unseal({ ...forged, phoneKey: phone.keys.publicKey })).toBeUndefined()
  })

  test("older than five minutes, from the future, or from before a restart is refused", async () => {
    const { door, phone, now, server } = await paired()
    expect(door.unseal(KeyDoor.seal(phone.keys, { ...door.lock()!, at: now.at + 5 * MINUTE + 1 }, add))).toBeUndefined()
    const restarted = server()
    expect(restarted.unseal(KeyDoor.seal(phone.keys, door.lock()!, add))).toBeUndefined()
    const box = KeyDoor.seal(phone.keys, door.lock()!, add)
    now.at += 5 * MINUTE + 1
    expect(door.unseal(box)).toBeUndefined()
  })

  test("with any part changed is refused", async () => {
    const { door, phone } = await paired()
    const box = KeyDoor.seal(phone.keys, door.lock()!, add)
    expect(door.unseal({ ...box, provider: "google" })).toBeUndefined()
    expect(door.unseal({ ...box, action: "pick" })).toBeUndefined()
    expect(door.unseal({ ...box, at: box.at + 1 })).toBeUndefined()
    expect(door.unseal({ ...box, data: Buffer.from(randomBytes(40)).toString("base64url") })).toBeUndefined()
    expect(door.unseal(box)).toMatchObject(add)
  })

  test("for another computer is refused", async () => {
    const { door, phone } = await paired()
    expect(
      door.unseal(KeyDoor.seal(phone.keys, { ...door.lock()!, computerKey: KeyDoor.newKeys().publicKey }, add)),
    ).toBeUndefined()
  })

  test("for a provider or an action the door doesn't know is refused", async () => {
    const { door, phone } = await paired()
    for (const odd of [
      { ...add, provider: "anthropic" },
      { ...add, action: "remove" },
    ])
      expect(door.unseal(KeyDoor.seal(phone.keys, door.lock()!, odd as never))).toBeUndefined()
  })
})

describe("proof that a let-in phone asks", () => {
  test("names one exact request, and is never taken for a key", async () => {
    const { door, phone } = await paired()
    const text = KeyDoor.asked("GET", "/api/skill")
    expect(door.unseal(KeyDoor.seal(phone.keys, door.lock()!, { action: "ask", text }))).toEqual({
      action: "ask",
      text,
      phone: "iPhone",
    })
    expect(text).not.toBe(KeyDoor.asked("GET", "/api/mcp"))
    expect(text).not.toBe(KeyDoor.asked("POST", "/api/skill"))
    expect(text).not.toBe(KeyDoor.asked("GET", "/api/skill", Buffer.from("x")))
    const box = KeyDoor.seal(phone.keys, door.lock()!, { action: "ask", text })
    expect(door.unseal({ ...box, action: "add", provider: "openai" })).toBeUndefined()
  })
})

describe("two servers on one computer", () => {
  test("the window's server opens the door and takes the digits, the other one answers the phone", async () => {
    const { door: window, server } = await computer()
    const relay = server()
    const mine = phone()
    await window.open()
    const { commitment } = relay.start()!
    const digits = mine.digits(commitment, (await relay.offer(mine.hello))!)
    expect(window.state()).toMatchObject({ open: true, phone: "iPhone" })
    expect(await window.type(digits)).toMatchObject({ result: "allowed" })
    const box = KeyDoor.seal(mine.keys, relay.lock()!, { action: "pick", provider: "google", text: "crd_1" })
    expect(relay.unseal(box)).toMatchObject({ text: "crd_1" })
    await window.remove(mine.keys.publicKey)
    expect(relay.lock()).toBeUndefined()
  })

  test("two phones at once: one is taken; tries typed at once all count", async () => {
    const { door, server } = await computer()
    await door.open()
    const other = server()
    const answers = await Promise.all([door.offer(phone().hello), other.offer(phone().hello)])
    expect(answers.filter(Boolean)).toHaveLength(1)
    const typed = await Promise.all([door.type("x"), other.type("x"), door.type("x")])
    expect(typed.map((answer) => answer.result).sort()).toEqual(["over", "wrong", "wrong"])
  })
})

describe("the file", () => {
  test("is the owner's alone; one that others could read, or that is damaged, lets nobody in", async () => {
    const { door, home, phone } = await paired()
    const file = join(home, "key-door.json")
    if (process.platform !== "win32") {
      expect((await stat(file)).mode & 0o777).toBe(0o600)
      await chmod(file, 0o644)
      expect(door.phones()).toEqual([])
      await chmod(file, 0o600)
    }
    expect(door.phones()).toHaveLength(1)
    const box = KeyDoor.seal(phone.keys, door.lock()!, { action: "add", provider: "openai", text: "sk-test-not-a-key" })
    await writeFile(file, (await readFile(file, "utf8")).slice(0, -20))
    expect(door.unseal(box)).toBeUndefined()
    expect(door.start()).toBeUndefined()
  })

  test("a reset puts every phone out and changes the lock", async () => {
    const { door, phone } = await paired()
    const before = door.lock()!
    await door.reset()
    expect(door.phones()).toEqual([])
    expect(
      door.unseal(KeyDoor.seal(phone.keys, before, { action: "add", provider: "openai", text: "sk-test-not-a-key" })),
    ).toBeUndefined()
    await door.open()
    expect(await door.offer(phone.hello)).not.toMatchObject({ computerKey: before.computerKey })
  })
})
