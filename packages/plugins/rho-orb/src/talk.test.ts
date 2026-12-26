import { afterEach, expect, test } from "bun:test"
import { batch, createRoot, createSignal } from "solid-js"
import type { VoiceBox } from "@openrho/plugin/gui"
import { createOrbTalk } from "./talk"

const disposers: (() => void)[] = []

afterEach(() => disposers.splice(0).forEach((dispose) => dispose()))

function setup(reads = true) {
  return createRoot((dispose) => {
    disposers.push(dispose)
    const [playing, setPlaying] = createSignal<string>()
    const [sounding, setSounding] = createSignal(true)
    const spoken: string[] = []
    const opened: true[] = []
    const [box, setBox] = createSignal<VoiceBox>()

    const talk = createOrbTalk({
      open: () => void opened.push(true),
      voice: {
        box: () => (box()?.visible() ? box() : undefined),
        reading: playing,
        sounding,
        read: async (key, text) => {
          spoken.push(text)

          if (reads) setPlaying(key)

          return reads
        },
        stop: () => setPlaying(undefined),
      },
    })

    const chat = (first?: { id: string; text: string }) => {
      const [listening, setListening] = createSignal(false)
      const [working, setWorking] = createSignal(false)
      const [trouble, setTrouble] = createSignal(false)
      const [waiting, setWaiting] = createSignal<{ done: number; total: number }>()
      const [reply, setReply] = createSignal(first)
      const [text, setText] = createSignal("")
      const [attached, setAttached] = createSignal(false)
      const [blocked, setBlocked] = createSignal(false)
      const [visible, setVisible] = createSignal(true)
      const sent: string[] = []
      let touched = false
      let done: (touched: boolean) => void = () => {}

      let moved: { shown: VoiceBox } | undefined

      const shown: VoiceBox = {
        visible,
        listen(options) {
          setListening(!waiting())
          done = options.done
        },
        finish() {
          setListening(false)
          done(touched)
        },
        listening,
        waiting,
        level: () => 0,
        trouble,
        text,
        canSend: () => !blocked() && (attached() || !!text().trim()),
        cancel() {
          setListening(false)
          done = () => {}
        },
        send() {
          sent.push(text())
          setText("")
        },
        working,
        // A blank page's question goes to a chat of its own.
        follow: () => moved?.shown.follow("") ?? { working, reply },
      }

      const opens = (next: { shown: VoiceBox }) => void (moved = next)

      return {
        shown,
        opens,
        sent,
        touch: () => void (touched = true),
        setText,
        setWorking,
        setReply,
        setTrouble,
        setWaiting,
        setListening,
        setAttached,
        setBlocked,
        setVisible,
      }
    }

    const say = (now: ReturnType<typeof chat>, words: string) => {
      talk.press()
      now.setText(words)
      talk.press()
    }

    const show = (next: VoiceBox) => {
      setBox(() => next)

      return () => void setBox(undefined)
    }

    return { talk, show, chat, say, spoken, opened, playing, setPlaying, setSounding }
  })
}

test("press, speak, send, and the new answer is read; an older one is not", () => {
  const { talk, show, chat, spoken, setPlaying, setSounding, opened } = setup()
  const now = chat({ id: "old", text: "An older answer" })
  show(now.shown)
  talk.press()
  expect(talk.phase()).toBe("listening")
  now.setText("What next?")
  talk.press()
  expect([now.sent, talk.phase(), spoken]).toEqual([["What next?"], "thinking", []])
  now.setWorking(true)
  now.setReply({ id: "new", text: "Ship it." })
  expect(spoken).toEqual([])
  setSounding(false)
  now.setWorking(false)
  // The voice is still loading.
  expect(talk.phase()).toBe("thinking")
  setSounding(true)
  expect([spoken, talk.phase()]).toEqual([["Ship it."], "speaking"])
  setPlaying(undefined)
  expect([talk.phase(), opened]).toEqual(["idle", []])
})

test("the first question moves to the chat's own page and its answer is still read", () => {
  const { talk, show, chat, say, spoken } = setup()
  const blank = chat()
  const page = chat()
  blank.opens(page)
  const leave = show(blank.shown)
  say(blank, "Hello")
  leave()
  expect(talk.phase()).toBe("thinking")
  show(page.shown)
  expect(talk.phase()).toBe("thinking")
  page.setWorking(true)
  page.setReply({ id: "a", text: "Hi." })
  page.setWorking(false)
  expect(spoken).toEqual(["Hi."])
})

test("saying nothing leaves a draft unsent, and an answer to typed words is not read aloud", () => {
  const { talk, show, chat, spoken } = setup()
  const now = chat()
  show(now.shown)
  now.setText("Half a thought")
  talk.press()
  talk.press()
  expect([now.sent, talk.phase()]).toEqual([[], "idle"])
  now.setWorking(true)
  expect(talk.phase()).toBe("thinking")
  now.setReply({ id: "a", text: "Typed." })
  now.setWorking(false)
  expect([spoken, talk.phase()]).toEqual([[], "idle"])
})

test("pressing while it speaks stops it and listens; a stopped agent leaves the orb idle", () => {
  const { talk, show, chat, say, spoken, playing } = setup()
  const now = chat()
  show(now.shown)
  say(now, "Go")
  now.setWorking(true)
  now.setReply({ id: "a", text: "Long answer" })
  now.setWorking(false)
  talk.press()
  expect([playing(), talk.phase()]).toEqual([undefined, "listening"])
  now.setText("Again")
  talk.press()
  now.setWorking(true)
  now.setWorking(false)
  expect([talk.phase(), spoken]).toEqual(["idle", ["Long answer"]])
})

test("a draft, words or a picture, is never sent along with what was said", () => {
  const words = setup()
  const box = words.chat()
  words.show(box.shown)
  box.setText("An older, private note")
  words.say(box, "An older, private note What time is it?")
  expect([box.sent, words.opened.length, words.talk.phase()]).toEqual([[], 1, "idle"])

  const picture = setup()
  const image = picture.chat()
  picture.show(image.shown)
  image.setAttached(true)
  picture.say(image, "What time is it?")
  expect([image.sent, picture.opened.length]).toEqual([[], 1])
})

test("what was typed while it listened is not sent; the window comes forward", () => {
  const { talk, show, chat, opened } = setup()
  const now = chat()
  show(now.shown)
  talk.press()
  now.setText("A private note")
  now.touch()
  talk.press()
  expect([now.sent, opened.length, talk.phase()]).toEqual([[], 1, "idle"])
})

test("the window comes forward when it has something to say", async () => {
  const none = setup()
  none.talk.press()
  expect(none.opened).toHaveLength(1)

  const download = setup()
  const first = download.chat()
  download.show(first.shown)
  first.setTrouble(true)
  expect(download.opened).toHaveLength(0)
  first.setTrouble(false)
  download.talk.press()
  first.setTrouble(true)
  first.setListening(false)
  expect([download.opened.length, download.talk.phase()]).toEqual([1, "idle"])

  const model = setup()
  const box = model.chat()
  model.show(box.shown)
  box.setBlocked(true)
  model.say(box, "Hello")
  expect([model.opened.length, box.sent, model.talk.phase()]).toEqual([1, [], "idle"])

  const refused = setup()
  const back = refused.chat()
  refused.show(back.shown)
  refused.say(back, "Hello")
  back.setText("Hello")
  expect([refused.opened.length, refused.talk.phase()]).toEqual([1, "idle"])

  const mute = setup(false)
  const silent = mute.chat()
  mute.show(silent.shown)
  mute.say(silent, "Hello")
  silent.setWorking(true)
  silent.setReply({ id: "a", text: "Hi." })
  silent.setWorking(false)
  await Bun.sleep(1)
  expect([mute.opened.length, mute.talk.phase()]).toEqual([1, "idle"])
})

test("turning it off while it listens closes the microphone and sends nothing", () => {
  const { talk, show, chat } = setup()
  const now = chat()
  show(now.shown)
  talk.press()
  now.setText("Never mind")
  talk.quiet()
  expect([now.shown.listening(), talk.phase()]).toEqual([false, "idle"])
  expect(now.sent).toEqual([])

  // The person's own dictation is not the orb's to stop.
  now.setListening(true)
  talk.quiet()
  expect(now.shown.listening()).toBe(true)
})

test("the answer comes from the chat it was asked in, not from the one opened meanwhile", () => {
  const { talk, show, chat, say, spoken } = setup()
  const asked = chat({ id: "a0", text: "Before" })
  const leave = show(asked.shown)
  say(asked, "How is the build?")
  asked.setWorking(true)
  leave()
  const other = chat({ id: "b0", text: "An older answer to something else" })
  show(other.shown)
  expect([spoken, talk.phase()]).toEqual([[], "thinking"])
  asked.setReply({ id: "a1", text: "Green." })
  asked.setWorking(false)
  expect(spoken).toEqual(["Green."])
})

test("a box that went out of sight or into shell mode while it listened is not sent", () => {
  const { talk, show, chat, opened } = setup()
  const now = chat()
  show(now.shown)
  talk.press()
  now.setText("remove everything")
  now.setVisible(false)
  now.shown.finish()
  expect([now.sent, opened.length]).toEqual([[], 1])
})

test("typing the next question before the agent starts is not a failed send", () => {
  const { talk, show, chat, say, opened, spoken } = setup()
  const now = chat()
  show(now.shown)
  say(now, "First")
  now.setText("Sec")
  expect([opened.length, talk.phase()]).toEqual([0, "thinking"])
  now.setWorking(true)
  now.setReply({ id: "a", text: "Answer." })
  now.setWorking(false)
  expect(spoken).toEqual(["Answer."])
})

test("pressed before it can listen: the window shows how far it is, and what is typed meanwhile is not sent", () => {
  const first = setup()
  const box = first.chat()
  first.show(box.shown)
  box.setWaiting({ done: 1, total: 10 })
  first.talk.press()
  box.setWaiting({ done: 5, total: 10 })
  expect([first.talk.phase(), first.opened.length]).toEqual(["thinking", 1])
  batch(() => {
    box.setWaiting(undefined)
    box.setListening(true)
  })
  expect(first.talk.phase()).toBe("listening")
  box.setText("What time is it?")
  first.talk.press()
  expect(box.sent).toEqual(["What time is it?"])

  const typed = setup()
  const draft = typed.chat()
  typed.show(draft.shown)
  draft.setWaiting({ done: 1, total: 10 })
  typed.talk.press()
  draft.setText("A private note")
  batch(() => {
    draft.setWaiting(undefined)
    draft.setListening(true)
  })
  draft.setText("A private note What time is it?")
  typed.talk.press()
  expect([draft.sent, typed.opened.length]).toEqual([[], 2])
})
