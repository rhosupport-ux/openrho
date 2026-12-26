/** @jsxImportSource @opentui/solid */
import { Plugin } from "@openrho/plugin/tui"
import { record } from "../../audio"
import { usePromptRef } from "../../context/prompt"
import type { PromptRef } from "../../component/prompt"
import { errorMessage } from "../../util/error"

type Ears = { maker: string; model: string }

type Saved = { ears?: Ears; creditTold?: boolean }

/** RHOBEAR's own listening, the usual one for a signed-in person. */
const OURS = { maker: "rhobear", model: "rhobear-asr-fast" }

const HELP = "/dictate records your voice and writes it into the box. /dictate cancel, /dictate voice (who writes it)."

type Price = { readonly usd?: number; readonly credits?: number; readonly per: string }

/** What a maker charges, in its own words; no price means the list does not say. */
const price = (value: Price | undefined) =>
  value?.usd !== undefined
    ? `$${value.usd} per ${value.per}`
    : value?.credits !== undefined
      ? `${value.credits} credits per ${value.per}`
      : undefined

// Speech-to-text models answer silence with words of their own ("Thank you."). A muted or refused microphone records
// silence, so a recording with no sample above this (16 bit, after the 44 byte header) is not sent.
const HEARD = 256
const silent = (wav: Uint8Array) =>
  !new Int16Array(wav.slice(44, wav.length - (wav.length % 2)).buffer).some((sample) => Math.abs(sample) > HEARD)

/**
 * `/dictate`: speak, and the words stand in the box. A signed-in person is heard by RHOBEAR; anybody else, and anybody
 * who prefers, by a company whose key they added. No other company hears a thing the person did not choose it for.
 */
export function setupDictate(context: Plugin.Context, listen: typeof record, prompt: () => { current?: PromptRef }) {
  const [saved, save] = context.storage.store<Saved>("dictate", { initial: {} })
  // What stops the microphone and hands back the recording, and who will write it down (nobody once the saved voice
  // stops working); set while it is open.
  let heard: { stop: () => Promise<Uint8Array>; ears: Promise<Ears | undefined> } | undefined
  let box: { current?: PromptRef } | undefined
  // The press being worked on: cancel and quitting end it, whatever it is waiting for.
  let pressed: AbortController | undefined
  // The microphone being opened: quitting before it is live still has to close it.
  let opening: Promise<(() => Promise<Uint8Array>) | undefined> | undefined
  // The microphone that is open while the account or a choice is awaited; `heard` owns it afterwards.
  let live: (() => Promise<Uint8Array>) | undefined
  // One press at a time: a second while the first is still choosing or writing would open a second microphone.
  let busy = false
  // Which press owns `busy`: one that was cancelled must not clear it for the press that took its place.
  let presses = 0
  // The press is only waiting for words to be written down: it holds no microphone, so cancel can let go at once.
  let writing = false

  const say = (message: string) => context.ui.toast.show({ message })
  const fail = (cause: unknown) => context.ui.toast.show({ message: errorMessage(cause), variant: "error" })
  const wordOf = (input: string | undefined) => (input ?? "").trim().toLowerCase()
  // A wait on the server must not keep the plugin busy after the person cancels.
  const cancelled = (signal: AbortSignal) =>
    new Promise<undefined>((resolve) => {
      if (signal.aborted) return resolve(undefined)
      signal.addEventListener("abort", () => resolve(undefined), { once: true })
    })
  // Closes a microphone that is open but not yet in `heard`; whoever closes it first owns it.
  const close = async (stop: () => Promise<Uint8Array>) => {
    if (live !== stop) return
    live = undefined
    await stop().catch(() => {})
  }

  // A server that shows nothing of the account (one without a password) reads as signed out.
  const signedIn = () => context.client.experimental.rhobear.account().then(Boolean, () => false)

  async function choose(signed?: boolean) {
    const ours = signed ?? (await signedIn())
    const makers = (await context.client.experimental.voice.makers()).makers.filter((maker) => maker.hears)
    // A maker whose list is only down just now still has its key: do not hide it or call the key gone.
    const ready = makers.filter((maker) => maker.ready)

    if (!ours && !ready.length) {
      const names = makers.map((maker) => maker.name).join(", ")
      await context.ui.dialog.alert({
        title: "Nothing to write with yet",
        message: `Sign in to RHOBEAR with /connect, or add or check your own voice key there${names ? `: ${names}` : ""}.`,
      })
      return
    }

    const maker = await context.ui.dialog.select({
      title: "Written down by",
      options: [
        ...(ours ? [{ title: "RHOBEAR", value: OURS.maker, footer: "From your plan, then your credit" }] : []),
        ...ready.map((item) => ({ title: item.name, value: item.id })),
      ],
    })
    if (!maker) return
    if (maker === OURS.maker) return keep(OURS)
    const model = await context.ui.dialog.select({
      title: "Model (paid to the maker with your key)",
      options: (await context.client.experimental.voice.maker.models({ makerID: maker })).transcription.map((item) => ({
        title: item.name,
        value: item.id,
        footer: price(item.price),
      })),
    })
    if (!model) return
    return keep({ maker, model })
  }

  async function keep(ears: Ears) {
    await save((draft) => {
      draft.ears = ears
    })
    // A choice made while the microphone is open is for what is being said now too.
    if (heard) heard = { stop: heard.stop, ears: Promise.resolve(ears) }
    return ears
  }

  /**
   * A saved own voice counts while its maker still has a key for it. A list that cannot be read just now is no proof
   * the key is gone: the maker itself says so if it is.
   */
  async function stillHeard(ears: Ears, quit: AbortSignal) {
    const makers = (await context.client.experimental.voice.makers({ signal: quit })).makers
    return makers.some((maker) => maker.id === ears.maker && maker.ready && maker.hears) ? ears : undefined
  }

  async function write(open: NonNullable<typeof heard>, quit: AbortSignal) {
    writing = true
    const sound = await open.stop()
    if (quit.aborted) return
    if (silent(sound)) return say("Nothing was heard. Check the microphone, and that this terminal may use it.")
    const known = await Promise.race([open.ears, cancelled(quit)])
    if (quit.aborted) return
    // Who hears a person never changes by itself: they pick, or the recording goes nowhere.
    if (!known) say("Your saved voice no longer works. Pick who writes this recording down.")
    const ears = known ?? (await choose())
    if (quit.aborted) return
    if (!ears) return say("Nothing was sent.")
    say("Writing it down…")
    const answer = await context.client.experimental.voice
      .transcription({ ...ears, payload: sound }, { signal: quit })
      .catch((error) => {
        if (quit.aborted) return undefined
        throw error
      })
    if (!answer || quit.aborted) return
    const text = answer.text.trim()
    if (!text) return say("Nothing was heard.")
    const ref = box?.current
    if (!ref) return say(`No box to write in. You said: ${text}`)
    const typed = ref.current.text.trimEnd()
    ref.set({ ...ref.current, text: typed ? `${typed} ${text}` : text })
  }

  /** Stops what is open or being written, and leaves nothing behind. */
  async function cancel() {
    pressed?.abort()
    const open = heard
    heard = undefined
    const pending = live
    live = undefined
    // A press that is only writing has no microphone left to close: let the next press start without waiting for it.
    if (writing && !open && !pending && !opening) busy = false
    await (open ? open.stop() : pending?.())
    return say("Dictation cancelled.")
  }

  const press = (input?: string): Promise<void> | void => {
    // Cancel is honoured at any moment: the person no longer wants to be heard, or to wait for the words.
    if (wordOf(input) === "cancel") return cancel().catch(fail)
    if (busy) return say("Still on the last press. /dictate cancel drops it.")
    const id = ++presses
    busy = true
    writing = false
    pressed = new AbortController()
    return run(input, pressed.signal)
      .catch(fail)
      .finally(() => {
        if (presses !== id) return
        busy = false
        writing = false
      })
  }

  /** Opens the microphone for this press. Nothing where the press was cancelled, or there is no microphone. */
  async function open(quit: AbortSignal, onLimit: () => void) {
    if (quit.aborted) return
    const task = listen({ onLimit }).then(async (stop) => {
      if (!quit.aborted) return stop
      // Cancelled while it was opening: closed again, and what it heard is dropped.
      await stop?.().catch(() => {})
      return undefined
    })
    opening = task
    const stop = await task.finally(() => {
      if (opening === task) opening = undefined
    })
    if (quit.aborted) return
    if (!stop) {
      say("This terminal found no microphone.")
      return
    }
    live = stop
    return stop
  }

  async function run(input: string | undefined, quit: AbortSignal) {
    const word = wordOf(input)

    if (word === "voice") {
      if (await choose()) say("Saved. /dictate writes with it.")
      return
    }

    if (word) return say(HELP)

    // An open recording is stopped even where there is no box: the microphone must not stay open.
    if (heard) {
      const open = heard
      heard = undefined
      return write(open, quit)
    }

    // Words with nowhere to go are not recorded, and not sent.
    if (!box?.current) return say("No box to write in here. Open a session, then press again.")

    // The microphone stops itself before the recording grows too long: write what it heard without another press.
    const onLimit = () => {
      if (!heard) return
      return press()
    }

    // The microphone opens while the account is asked: a person who speaks as they press otherwise loses the first words.
    let stop = await open(quit, onLimit)
    if (!stop) return

    // A list that cannot be read is no proof the key is gone: the maker itself says so if it is.
    const savedOwn = saved.ears && saved.ears.maker !== OURS.maker ? saved.ears : undefined
    const still = savedOwn ? stillHeard(savedOwn, quit).catch(() => savedOwn) : undefined
    let ears: Ears | undefined
    try {
      const signed = await Promise.race([signedIn(), cancelled(quit)])
      if (quit.aborted) return
      const kept = saved.ears?.maker === OURS.maker && !signed ? undefined : saved.ears
      ears = kept ?? (signed ? OURS : undefined)
      if (!ears) {
        // Nothing is recorded while a person picks who hears them: closed for the question, opened again after it.
        await close(stop)
        ears = await choose(signed)
        if (!ears || quit.aborted) return
        const again = await open(quit, onLimit)
        if (!again) return
        stop = again
      }
    } finally {
      if (!ears || quit.aborted) await close(stop)
    }
    if (!ears || quit.aborted) return
    heard = { stop, ears: still ?? Promise.resolve(ears) }
    live = undefined
    const ours = ears.maker === OURS.maker
    const first = ours && !saved.creditTold
    if (first)
      await save((draft) => {
        draft.creditTold = true
      })
    const who = ours
      ? first
        ? "RHOBEAR writes it down from your plan, then your credit. "
        : "RHOBEAR writes it down. "
      : ""
    const key = context.keymap.shortcuts("session.dictate")[0]
    say(
      key
        ? `Listening. ${who}Press ${key} or run /dictate again when you are done. It stops by itself if it gets too long.`
        : `Listening. ${who}Run /dictate again when you are done. It stops by itself if it gets too long.`,
    )
  }

  context.ui.slot({
    append: "app",
    render() {
      box = prompt()
      context.keymap.layer(() => ({
        mode: "global",
        commands: [
          {
            id: "session.dictate",
            title: "Dictate into the box",
            description: HELP,
            group: "Session",
            palette: true,
            slash: { name: "dictate", arguments: true },
            run: press,
          },
        ],
      }))
      return null
    },
  })

  // Quitting or disabling the plugin stops a recording that is still open, so its speech is not left in a temp folder.
  return async () => {
    pressed?.abort()
    await opening?.catch(() => undefined)
    const open = heard
    heard = undefined
    const pending = live
    live = undefined
    await (open ? open.stop() : pending?.())
  }
}

export default Plugin.define({
  id: "openrho.prompt.dictate",
  setup: (context) => setupDictate(context, record, usePromptRef),
})
