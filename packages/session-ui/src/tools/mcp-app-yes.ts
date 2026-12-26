import { createSignal } from "solid-js"

const [said, setSaid] = createSignal<ReadonlyMap<string, boolean>>(new Map())

/** With the address, for a connector's name can point somewhere else tomorrow. */
const key = (sessionID: string, server: string, host: string | undefined) => JSON.stringify([sessionID, server, host])

/**
 * What the person said to the panels of a connector in a chat, once for each chat. A panel is a page from outside, and
 * where it connects with WebRTC no policy of ours reaches, so nothing of it is fetched or run before a yes. Kept until
 * the app closes.
 */
export const McpAppYes = {
  said: (sessionID: string, server: string, host: string | undefined) => said().get(key(sessionID, server, host)),
  say: (sessionID: string, server: string, host: string | undefined, answer: boolean) => {
    setSaid((before) => new Map([...before, [key(sessionID, server, host), answer]]))
  },
}
