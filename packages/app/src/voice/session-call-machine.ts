export type SessionCallOutcome = "succeeded" | "failed" | "interrupted"

/** One thing the person said. */
export type Question = { readonly id: string; readonly words: string }

type Side =
  | { readonly status: "none" }
  /** The side chat is being made; what was asked meanwhile waits here, in order. */
  | { readonly status: "making"; readonly waiting: readonly [Question, ...Question[]] }
  | { readonly status: "ready"; readonly sideID: string }

export type SessionCallState =
  | { readonly status: "idle"; readonly attempt: number }
  | {
      readonly status: "open"
      /** Counts the side chats this talk began to make, so a late one is told from the one waited for. */
      readonly attempt: number
      /** The chat the talk belongs to. It is never the side chat. */
      readonly mainID: string
      readonly side: Side
      /** The main chat worked while the talk stood beside it: its end is news. */
      readonly beside: boolean
      /**
       * The chat rang and was answered: it is who the person talks with, though it works, until it has taken their first
       * words or its run ends.
       */
      readonly called: boolean
    }
  | { readonly status: "closed"; readonly attempt: number }

export type SessionCallEvent =
  | { readonly type: "join"; readonly sessionID: string; readonly working: boolean; readonly called?: boolean }
  /** `working` is read as the question is asked, never kept from before. */
  | { readonly type: "asked"; readonly question: Question; readonly working: boolean }
  | { readonly type: "side.made"; readonly attempt: number; readonly sideID: string }
  | { readonly type: "side.failed"; readonly attempt: number }
  /** The person orders the main chat to stop: that it has stopped is said, however it came to work. */
  | { readonly type: "stopping" }
  | { readonly type: "main.settled"; readonly sessionID: string; readonly outcome: SessionCallOutcome }
  /** The person went to another chat: from now on their words go there. `sideID`: this talk's side chat for it. */
  | {
      readonly type: "followed"
      readonly sessionID: string
      readonly working: boolean
      readonly called?: boolean
      readonly sideID?: string
    }
  /** The chat of an open talk rang and was answered. */
  | { readonly type: "called"; readonly sessionID: string }
  /** The chat has taken up words this talk sent it. */
  | { readonly type: "taken"; readonly sessionID: string }
  | { readonly type: "close" }

export type SessionCallEffect =
  | { readonly type: "main.ask"; readonly sessionID: string; readonly question: Question }
  | { readonly type: "side.make"; readonly attempt: number; readonly sessionID: string; readonly named: string }
  | { readonly type: "side.ask"; readonly sideID: string; readonly questions: readonly [Question, ...Question[]] }
  /** No side chat: the questions wait in the chat they were asked about, and the talk says so. */
  | { readonly type: "main.wait"; readonly sessionID: string; readonly questions: readonly [Question, ...Question[]] }
  | { readonly type: "main.announce"; readonly outcome: SessionCallOutcome }

export type SessionCallTransition = {
  readonly state: SessionCallState
  readonly effects: readonly SessionCallEffect[]
}

export function createSessionCallState(): SessionCallState {
  return { status: "idle", attempt: 0 }
}

export function transitionSessionCall(state: SessionCallState, event: SessionCallEvent): SessionCallTransition {
  if (event.type === "close") return { state: { status: "closed", attempt: state.attempt }, effects: [] }

  if (event.type === "join") {
    if (state.status !== "idle") return unchanged(state)

    return {
      state: {
        status: "open",
        attempt: state.attempt,
        mainID: event.sessionID,
        side: { status: "none" },
        beside: event.working && !event.called,
        called: event.working && !!event.called,
      },
      effects: [],
    }
  }

  if (state.status !== "open") return unchanged(state)

  if (event.type === "asked") return asked(state, event.question, event.working)

  if (event.type === "called") {
    if (state.mainID !== event.sessionID) return unchanged(state)

    return { state: { ...state, beside: false, called: true }, effects: [] }
  }

  if (event.type === "taken") {
    if (state.mainID !== event.sessionID || !state.called) return unchanged(state)

    return { state: { ...state, called: false }, effects: [] }
  }

  if (event.type === "side.made") {
    if (state.side.status !== "making" || state.attempt !== event.attempt) return unchanged(state)

    return {
      state: { ...state, side: { status: "ready", sideID: event.sideID } },
      effects: [{ type: "side.ask", sideID: event.sideID, questions: state.side.waiting }],
    }
  }

  if (event.type === "side.failed") {
    if (state.side.status !== "making" || state.attempt !== event.attempt) return unchanged(state)

    return {
      state: { ...state, side: { status: "none" } },
      effects: [{ type: "main.wait", sessionID: state.mainID, questions: state.side.waiting }],
    }
  }

  if (event.type === "stopping") return { state: { ...state, beside: true }, effects: [] }

  if (event.type === "main.settled") {
    if (state.mainID !== event.sessionID || !(state.beside || state.called)) return unchanged(state)
    // What the caller said was the news: that its run then ended well is not.
    const quiet = state.called && event.outcome === "succeeded"

    return {
      state: { ...state, beside: false, called: false },
      effects: quiet ? [] : [{ type: "main.announce", outcome: event.outcome }],
    }
  }

  // A look at the side chat does not make it the chat the talk is about.
  if (
    event.sessionID === state.mainID ||
    (state.side.status === "ready" && state.side.sideID === event.sessionID)
  )
    return unchanged(state)

  return {
    state: {
      ...state,
      mainID: event.sessionID,
      side: event.sideID ? { status: "ready", sideID: event.sideID } : { status: "none" },
      beside: event.working && !event.called,
      called: event.working && !!event.called,
    },
    effects:
      state.side.status === "making"
        ? [{ type: "main.wait", sessionID: state.mainID, questions: state.side.waiting }]
        : [],
  }
}

function asked(
  state: Extract<SessionCallState, { status: "open" }>,
  question: Question,
  working: boolean,
): SessionCallTransition {
  // One that is being made takes what is asked meanwhile, also when the main chat has just ended: the order stays.
  if (state.side.status === "making" && !state.called)
    return {
      state: { ...state, side: { status: "making", waiting: [...state.side.waiting, question] } },
      effects: [],
    }

  if (!working || state.called)
    return { state, effects: [{ type: "main.ask", sessionID: state.mainID, question }] }

  if (state.side.status === "ready")
    return {
      state: { ...state, beside: true },
      effects: [{ type: "side.ask", sideID: state.side.sideID, questions: [question] }],
    }

  const attempt = state.attempt + 1

  return {
    state: { ...state, attempt, side: { status: "making", waiting: [question] }, beside: true },
    effects: [{ type: "side.make", attempt, sessionID: state.mainID, named: question.words }],
  }
}

export type SpokenOrder =
  | { readonly type: "stop" }
  | { readonly type: "tell"; readonly words: string }
  /** A bare "stop" is for the voice that is speaking, not for anybody's work. */
  | { readonly type: "silence" }

const PLEASE = String.raw`(?:(?:please|hey|ok|okay|now|and|then|just|can you|could you|would you|will you)[\s,]+)*`

/** The chat that works, as people call it. */
const MAIN = String.raw`(?:it|that|the (?:main |other |original )?(?:one|chat|agent|work)|main)`

/** What can be stopped by name. "Stop that" may well mean the voice, so the side chat's model decides it. */
const WORK = String.raw`(?:it|the (?:main |other |original )?(?:one|chat|agent|work))`

const VERB = String.raw`(?:stop|cancel|interrupt|halt|abort)`

const END = String.raw`(?:[\s,]+(?:now|please|right now|immediately))*[\s.!]*$`

const STOP = new RegExp(`^${PLEASE}${VERB}(?: working on)? ${WORK}${END}`, "i")

const TOLD_TO_STOP = new RegExp(`^${PLEASE}(?:tell|ask) ${MAIN} to ${VERB}(?: ${WORK}| work| working)?${END}`, "i")

const SILENCE = new RegExp(`^${PLEASE}(?:stop|quiet|be quiet|shush|stop talking)${END}`, "i")

const TELL = new RegExp(`^${PLEASE}(?:tell|ask) ${MAIN} (?:to|that|not to) \\S[^]*$`, "i")

const TELLING = new RegExp(`^${PLEASE}(?:tell|ask) ${MAIN} (?:to |that )?`, "i")

/**
 * The plain English orders, understood without a model and so without a wait. Everything else, in any language, goes to
 * the side chat, whose model has a tool for each of the two.
 */
export function spokenOrder(said: string): SpokenOrder | undefined {
  const text = said.trim()

  if (SILENCE.test(text)) return { type: "silence" }

  if (STOP.test(text) || TOLD_TO_STOP.test(text)) return { type: "stop" }

  if (!TELL.test(text)) return undefined
  const words = text.replace(TELLING, "").trim()

  return { type: "tell", words: `${words.charAt(0).toUpperCase()}${words.slice(1)}` }
}

function unchanged(state: SessionCallState): SessionCallTransition {
  return { state, effects: [] }
}
