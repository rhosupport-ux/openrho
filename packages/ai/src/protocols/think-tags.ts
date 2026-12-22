// Some OpenAI-compatible servers (llama.cpp, vLLM and LM Studio without a reasoning parser) leave a model's reasoning
// inside the ordinary content stream, as `<think>...</think>`. This splits that stream into reasoning and text as it
// arrives. Nothing is held back beyond a few characters that could still turn into a tag, except as noted below.
//
// A tag is only read at the very start of a reply, so prose that mentions `<think>` later stays text. A model whose
// chat template already writes `<think>` into the prompt never streams the opener, so its reply starts inside the
// reasoning and ends with a bare `</think>`: that is read only when the model's compatibility says so (`thinkInPrompt`).
// Until that tag arrives nobody can tell reasoning from an answer given without thinking, so such a reply is held.
const OPEN = "<think>"
const CLOSE = "</think>"

export type Segment = { readonly kind: "text" | "reasoning"; readonly text: string }

export interface State {
  /** `start`: nothing decided yet. `think`: inside reasoning. `text`: past it, everything is text. */
  readonly mode: "start" | "think" | "text"
  /** Characters held because they may still become a tag. */
  readonly held: string
  /** The closing tag was seen, so leading blank lines of the answer are dropped. */
  readonly trim: boolean
  /** The reply has no opener, so everything up to the closing tag is held: without that tag it is the answer. */
  readonly bare: boolean
}

export const initial = (thinkInPrompt: boolean): State => ({
  mode: thinkInPrompt ? "think" : "start",
  held: "",
  trim: false,
  bare: thinkInPrompt,
})

// Longest suffix of `text` that is a proper prefix of `tag`.
const partial = (text: string, tag: string) => {
  for (let length = Math.min(text.length, tag.length - 1); length > 0; length--)
    if (tag.startsWith(text.slice(text.length - length))) return length
  return 0
}

export const push = (state: State, chunk: string): readonly [State, ReadonlyArray<Segment>] => {
  if (state.mode === "text") {
    const text = state.trim ? chunk.replace(/^\s+/, "") : chunk
    return [text ? { ...state, trim: false } : state, text ? [{ kind: "text", text }] : []]
  }
  const segments: Segment[] = []
  let mode = state.mode
  let rest = state.held + chunk
  if (mode === "start") {
    const lead = rest.trimStart()
    if (lead === "") return [{ ...state, held: rest }, []]
    if (lead.startsWith(OPEN)) {
      mode = "think"
      rest = lead.slice(OPEN.length)
    } else if (OPEN.startsWith(lead)) return [{ ...state, held: rest }, []]
    else return [{ mode: "text", held: "", trim: false, bare: false }, [{ kind: "text", text: rest }]]
  }
  const end = rest.indexOf(CLOSE)
  if (end >= 0) {
    if (end > 0) segments.push({ kind: "reasoning", text: rest.slice(0, end) })
    const after = rest.slice(end + CLOSE.length).replace(/^\s+/, "")
    if (after) segments.push({ kind: "text", text: after })
    return [{ mode: "text", held: "", trim: after === "", bare: false }, segments]
  }
  if (state.bare) return [{ ...state, held: rest }, []]
  const keep = partial(rest, CLOSE)
  const emit = rest.slice(0, rest.length - keep)
  if (emit) segments.push({ kind: "reasoning", text: emit })
  return [{ mode, held: rest.slice(rest.length - keep), trim: false, bare: false }, segments]
}

/** What is still held when the stream ends: a half-tag, or a whole reply that never closed the reasoning it was expected to start in. */
export const flush = (state: State): ReadonlyArray<Segment> => {
  if (!state.held) return []
  return [{ kind: state.mode === "think" && !state.bare ? "reasoning" : "text", text: state.held }]
}
