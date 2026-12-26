/**
 * Dictation through RHOBEAR transcription: one live websocket, paid by the audio second from a plan's daily voice time or
 * the account's credit. It runs only when the person chose it.
 */
import WebSocket from "ws"
import type { DictationEvent, DictationSession } from "./dictation-kit"

const REASONS: Record<number, string> = {
  401: "RHOBEAR did not accept the sign-in. Sign in again, or dictate on this computer.",
  402: "There is no voice time or credit left on this account. Dictate on this computer, or add credit.",
  429: "Too many dictations are open on this account. Close one and try again.",
  503: "RHOBEAR transcription is busy. Try again shortly, or dictate on this computer.",
}

const LOST = "The connection to RHOBEAR transcription was lost. The words so far are kept."

export function listenHosted(
  route: { baseUrl: string; key: string },
  on: (event: DictationEvent) => void,
): DictationSession {
  const url = `${route.baseUrl.replace(/\/+$/, "").replace(/^http/, "ws")}/audio/transcriptions/realtime`
  const socket = new WebSocket(url, { headers: { authorization: `Bearer ${route.key}` }, handshakeTimeout: 15_000 })
  const waiting: (Buffer | string)[] = [JSON.stringify({ type: "session.update", session: { sample_rate: 16_000 } })]
  let heard = ""
  let finishing: ReturnType<typeof setTimeout> | undefined
  let ended = false

  const end = (event?: DictationEvent) => {
    if (ended) return
    ended = true
    clearTimeout(finishing)
    socket.close()

    if (event) on(event)
  }

  const send = (data: Buffer | string) => {
    if (ended) return

    if (socket.readyState === WebSocket.OPEN) return socket.send(data)
    waiting.push(data)
  }

  socket.on("open", () => waiting.splice(0).forEach((data) => socket.send(data)))
  // The address and the answer's body stay out of the message; the status is enough to say what to do.
  socket.on("unexpected-response", (_request, response) =>
    end({
      type: "error",
      message:
        REASONS[response.statusCode ?? 0] ??
        "RHOBEAR transcription could not start. Dictate on this computer, or try again.",
    }),
  )
  socket.on("error", () =>
    end({
      type: "error",
      message: heard
        ? LOST
        : "RHOBEAR transcription could not be reached. Check the connection, or dictate on this computer.",
    }),
  )
  socket.on("close", () => end({ type: "error", message: LOST }))
  socket.on("message", (data) => {
    // SAFETY: our own service's events; anything else has no known type and is ignored.
    const event = JSON.parse(String(data)) as { type?: string; delta?: string; transcript?: string }

    if (event.type?.endsWith("transcription.delta") && event.delta) {
      heard += event.delta
      // Words arrive in pieces: the one still being spelled is live, everything before it is settled.
      const at = heard.lastIndexOf(" ")
      on({ type: "words", settled: heard.slice(0, Math.max(0, at)).trim(), live: heard.slice(at + 1) })
    }

    if (event.type?.endsWith("transcription.completed")) {
      heard = event.transcript ?? heard

      if (finishing) end({ type: "done", text: heard.trim() })
    }
  })

  return {
    write: (samples) =>
      send(Buffer.from(Int16Array.from(samples, (value) => Math.max(-32768, Math.min(32767, value * 32768))).buffer)),
    finish() {
      send(JSON.stringify({ type: "input_audio_buffer.commit" }))
      // The words on screen are the answer when the last ones never come.
      finishing ??= setTimeout(() => end({ type: "done", text: heard.trim() }), 5_000)
    },
    cancel: () => end(),
  }
}
