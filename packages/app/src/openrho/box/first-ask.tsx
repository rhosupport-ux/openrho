import { arrived } from "@/openrho/arrived"
import { createResource } from "solid-js"
import { useServerSDK } from "@/runtime/server/client"
import { Glyph } from "../kit"

/** Whether nobody has chatted here yet. Until the engine says so, it is the usual new chat. */
export function useNeverChatted() {
  const sdk = useServerSDK()

  const [none] = createResource(() =>
    sdk.api.session.list({ parentID: null, limit: 1 }).then(
      (answer) => answer.data.length === 0,
      () => false,
    ),
  )

  return () => arrived(none) === true
}

/** One good first thing to ask: pressing it asks it. */
export function FirstAsk(props: { text: string; onAsk: (text: string) => void }) {
  return (
    <button type="button" class="openrho-first-ask" onClick={() => props.onAsk(props.text)}>
      <span>{props.text}</span>
      <Glyph name="right" small />
    </button>
  )
}
