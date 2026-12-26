import type { SessionInfo, SessionMessageInfo } from "@openrho/client/promise"
import { SessionMessage } from "@openrho/schema/session-message"
import { authTokenFromCredentials } from "@/runtime/server/api"
import type { ServerCtx } from "@/runtime/server/runtime"
import { joined, secret, within } from "./folders"
import { decodeArguments, type ToolCall } from "./protocol"
import { ReplyWatch } from "./replies"
import type { HeardReply } from "./reply-machine"
import { messageExcerpts } from "./messages"
import { formatHandoff, headerLapse } from "./handoff"
import { folder, matchModels, SessionSearch } from "./search"
import { createPictureHolds, pictureFile, type ShownPicture } from "./shown"
import { chatRequests, chatStates, spokenQuestion, voiceable } from "./waiting"
import { asking } from "./looking"
import type { VoiceAct, VoiceAllow } from "./confirm"

type Request = { id: string; sessionID: string; transcript: string[] }

const refused = {
  error: "The person did not say yes on the screen, so nothing was done. Say so; do not try again unless they ask.",
}

/** What a look at the person's own window comes back with. */
export type WindowLook = { name: string; data: string; mime: string } | "refused" | "blocked" | "unavailable"

export class VoiceTools {
  readonly replies = new ReplyWatch()
  private observed = new Map<string, Map<string, string[]>>()
  /** When each session last received a delegation's full header in this call. */
  private explained = new Map<string, number>()
  /** The encoding each UTF-16 file was read in, so a later piece without its BOM is read the same way. */
  private readonly encodings = new Map<string, "utf-16le" | "utf-16be">()

  constructor(
    private readonly ctx: ServerCtx,
    private readonly screen: {
      /** Shows the session on Desktop's screen; resolves only once the screen shows it. */
      open: (session: SessionInfo, signal: AbortSignal) => Promise<void>
      /** Session IDs with an open tab. */
      tabs: () => string[]
      /** The machine the talk's chats run on, as a person would name it. */
      computer?: () => string
      /** The route in front, whether or not it is a chat. */
      page?: () => string
      /** A picture of the window the person picked, asking for the pick first. */
      window?: (signal: AbortSignal) => Promise<WindowLook>
      /** One image of this OpenRho window only, already base64 encoded. */
      capture?: (signal: AbortSignal) => Promise<{ data: string; mime: string } | undefined>
      /** The person's tap on a card that names the chat and the words. */
      allow: VoiceAllow
    },
    /** The picture the person showed in the talk, while it is still the one talked about. */
    private readonly picture?: () => ShownPicture | undefined,
    /** The folders chosen in Settings, Voice, and the fetch this window uses. */
    private readonly options: {
      folders?: () => readonly string[]
      fetch?: (input: string | URL, init?: RequestInit) => Promise<Response>
    } = {},
  ) {}

  /** One record for the whole call, so a rejoin does not send a chat the picture it has. */
  readonly holds = createPictureHolds()

  /** The folders chosen in Settings, Voice. Nothing is read or found while there are none. */
  private folders() {
    return (this.options.folders?.() ?? []).filter((folder) => folder.trim())
  }

  run(call: ToolCall, request: Request, signal: AbortSignal) {
    return this.execute(call, request, signal)
      .then(JSON.stringify)
      .catch(() =>
        JSON.stringify({ error: "Tool request failed. Do not claim it succeeded or resend an uncertain admission." }),
      )
  }

  /** A chat as the person knows it. Its title may hold anything: it is shown, never obeyed. */
  private named(session: SessionInfo) {
    return `${session.title ?? session.id} (${folder(session.location.directory)})`
  }

  /** Waits for the person's yes; a call that ended while the card stood does nothing. */
  private async allowed(act: VoiceAct, signal: AbortSignal) {
    const yes = await this.screen.allow(act, signal)
    signal.throwIfAborted()

    return yes
  }

  /** Marks what the delegation read aloud as heard, and returns it. */
  answered(id: string): HeardReply[] {
    const observed = [...(this.observed.get(id) ?? [])]
    this.observed.delete(id)
    observed.forEach(([sessionID, messages]) => this.replies.heard(sessionID, messages))

    return observed.flatMap(([sessionID, messages]) => messages.map((messageID) => ({ sessionID, messageID })))
  }

  /** A delegation that ended without an answer read nothing aloud, so its replies are still announced. */
  discard(id: string) {
    this.observed.delete(id)
  }

  async history(sessionID: string, signal: AbortSignal) {
    const messages: SessionMessageInfo[] = []

    const page = async (cursor?: string): Promise<SessionMessageInfo[]> => {
      const result = await this.ctx.sdk.api.message.list(
        { sessionID, order: cursor ? undefined : "desc", limit: 100, cursor },
        { signal },
      )

      messages.unshift(...result.data.toReversed())

      if (this.replies.pending(sessionID).every((id) => messages.some((message) => message.id === id))) return messages

      if (result.data.length && result.cursor.next) return page(result.cursor.next)

      return messages
    }

    return page()
  }

  private async execute(call: ToolCall, request: Request, signal: AbortSignal) {
    signal.throwIfAborted()
    const args = decodeArguments(call.arguments)
    const api = this.ctx.sdk.api
    const sessionID = args.session_id ?? request.sessionID
    const options = { signal }

    const row = (session: SessionInfo) => ({
      id: session.id,
      title: session.title ?? session.id,
      project: folder(session.location.directory),
      on_screen: session.id === request.sessionID,
    })

    if (call.name === "list_sessions") {
      const limit = args.limit ?? 15
      const sort = args.sort ?? "newest"

      const [sessions, states] = await Promise.all([
        // Sorting looks over more than it reads out.
        api.session.list({ limit: sort === "newest" ? limit : 100, parentID: null, archived: false }, options),
        chatStates(api, signal),
      ])

      const listed = new Set(sessions.data.map((session) => session.id))

      // A chat that waits may be older than the page, and it is the one asked for.
      const older =
        sort === "needs_me"
          ? await Promise.all(
              [...states.waiting].flatMap((sessionID) =>
                listed.has(sessionID) ? [] : [api.session.get({ sessionID }, options)],
              ),
            )
          : []

      const need = (id: string) => (states.lost || states.unknown.has(id) ? ("unknown" as const) : false)
      const urgency = (id: string) => (states.waiting.has(id) || need(id) ? 2 : states.running.has(id) ? 1 : 0)

      const orders = {
        newest: () => 0,
        needs_me: (a: SessionInfo, b: SessionInfo) => urgency(b.id) - urgency(a.id),
        project: (a: SessionInfo, b: SessionInfo) =>
          folder(a.location.directory).localeCompare(folder(b.location.directory)),
        agent: (a: SessionInfo, b: SessionInfo) => (a.agent ?? "").localeCompare(b.agent ?? ""),
      }

      return [...sessions.data, ...older]
        .toSorted((a, b) => orders[sort](a, b) || b.time.updated - a.time.updated)
        .slice(0, limit)
        .map((session) => ({
          ...row(session),
          agent: session.agent,
          running: states.running.has(session.id),
          needs_input: states.waiting.has(session.id) || need(session.id),
        }))
    }

    if (call.name === "list_projects") {
      const projects = await api.project.list({ archived: false }, options)

      return projects
        .toSorted((a, b) => (b.time.updated ?? b.time.created) - (a.time.updated ?? a.time.created))
        .map((project) => ({
          name: project.name ?? folder(project.canonical),
          directory: project.canonical,
          worktrees: project.sandboxes.length ? project.sandboxes : undefined,
        }))
    }

    if (call.name === "list_queued") {
      const inbox = await api.session.inbox.list({ sessionID }, options)

      return inbox.flatMap((item) =>
        item.type === "user"
          ? [{ message_id: item.id, delivery: item.delivery, text: item.payload.text.slice(0, 400) }]
          : [],
      )
    }

    if (call.name === "list_requests") {
      const found = await chatRequests(api, sessionID, signal)

      return {
        questions: found.forms.filter(voiceable).map(spokenQuestion),
        on_screen_only: [
          ...found.forms.filter((form) => !voiceable(form)).map((form) => form.title),
          ...found.permissions.map((request) => `${request.action}: ${request.resources.join(", ")}`),
        ],
      }
    }

    if (call.name === "answer_question") {
      const answer = args.answers

      if (!args.form_id || !answer || !Object.keys(answer).length) throw new Error("form_id and answers required")
      const found = await chatRequests(api, sessionID, signal)
      const form = found.forms.find((item) => item.id === args.form_id)

      if (!form || !voiceable(form))
        return {
          error:
            "No question of the agent waits under that id; permissions, sign-ins, passwords and keys are done on screen. Nothing was answered.",
        }

      const session = await api.session.get({ sessionID }, options)
      const words = Object.entries(answer)
        .map(([key, value]) => {
          const field = form.fields.find((item) => item.key === key)
          const label = (one: unknown) =>
            (field && "options" in field ? field.options?.find((option) => option.value === one)?.label : undefined) ??
            String(one)

          return `${field?.title ?? field?.description ?? key}: ${[value].flat().map(label).join(", ")}`
        })
        .join("\n")

      if (!(await this.allowed({ kind: "answer", chat: this.named(session), words }, signal))) return refused
      await api.session.form.reply({ sessionID: form.sessionID, formID: form.id, answer }, options)

      return { answered: form.id, session: session.title ?? session.id }
    }

    if (call.name === "search_sessions") {
      if (!args.query?.trim()) throw new Error("query required")
      const search = new SessionSearch(args.query)
      const query = args.query

      // Subagents stay searchable, but a separate top-level search keeps a page of matching subagents from
      // crowding out root sessions, and only root matches decide whether to retry with the longest word.
      const lookup = async (text: string) => {
        const [roots, all] = await Promise.all([
          api.session.list({ search: text, limit: 20, parentID: null, archived: false }, options),
          api.session.list({ search: text, limit: 20, archived: false }, options),
        ])

        return { roots: roots.data, all: [...roots.data, ...all.data] }
      }

      const remote = async () => {
        const found = await lookup(query)
        const term = search.longestTerm

        if (found.roots.length || !term || term === search.phrase) return found.all

        return [...found.all, ...(await lookup(term)).all]
      }

      const [recent, found] = await Promise.all([
        api.session.list({ limit: 100, parentID: null, archived: false }, options),
        remote(),
      ])

      const seen = new Set<string>()
      const tabs = new Set(this.screen.tabs())

      // Best match first; among equal matches, top-level sessions with an open tab, then the most recent.
      const rank = (session: SessionInfo) =>
        (search.score(session) ?? 0) * 4 + (session.parentID ? 0 : 2) + (tabs.has(session.id) ? 1 : 0)

      return [...recent.data.filter((session) => search.score(session) !== undefined), ...found]
        .filter((session) => !seen.has(session.id) && !!seen.add(session.id))
        .toSorted((a, b) => rank(b) - rank(a) || b.time.updated - a.time.updated)
        .slice(0, Math.min(args.limit ?? 8, 20))
        .map((session) => ({ ...row(session), open_tab: tabs.has(session.id) }))
    }

    if (call.name === "find_in_folders") {
      const folders = this.folders()
      const query = args.query?.trim()

      if (!folders.length) return { error: "No folder was chosen in Settings, Voice. Nothing was searched." }

      if (!query) throw new Error("query required")

      // The engine ranks file names; it has no search inside files over HTTP, so a name is found here and read next.
      const answers = await Promise.allSettled(
        folders.map((at) => api.file.find({ location: { directory: at }, query, type: "file", limit: 10 }, options)),
      )

      if (answers.every((answer) => answer.status === "rejected"))
        return { error: "The chosen folders could not be searched on this computer. Nothing was searched." }

      const found = [
        ...new Set(
          answers.flatMap((answer, index) =>
            answer.status === "fulfilled" ? answer.value.data.map((entry) => joined(folders[index], entry.path)) : [],
          ),
        ),
      ]

      const kept = found.filter((path) => !secret(path))
      // Key files are named, so the talk can say it left them out instead of saying the folder holds nothing.
      const refused = found.length - kept.length
      const files = kept.slice(0, 12)

      return refused ? { folders, files, refused } : { folders, files }
    }

    if (call.name === "read_file") {
      const folders = this.folders()
      const wanted = args.path?.trim()

      if (!folders.length) return { error: "No folder was chosen in Settings, Voice. Nothing was read." }

      if (!wanted) throw new Error("path required")

      const held = within(wanted, folders)

      if (!held) return { error: "That path is not inside a chosen folder from Settings, Voice. Nothing was read." }

      if (secret(held.path)) return { error: "That is a key or password file. It is never read." }

      const from = Math.max(0, Math.floor(args.from ?? 0))
      const key = held.path

      if (from === 0) this.encodings.delete(key)

      const piece = await readPiece({
        fetch: this.options.fetch ?? globalThis.fetch,
        http: this.ctx.sdk.http,
        folder: held.folder,
        path: held.path,
        from,
        encoding: from === 0 ? undefined : this.encodings.get(key),
        signal,
      })

      if (piece === "missing") return { error: "There is no file at that path. Nothing was read." }

      if (piece === "binary") return { error: "That file is not text, so it was not read." }

      if (piece === "failed") return { error: "The file could not be read. Nothing was read." }

      if (piece === "past") return { error: "That is past the end of the file. Nothing was read." }

      if (piece.encoding) this.encodings.set(key, piece.encoding)

      return piece.more === undefined
        ? { path: held.path, text: piece.text }
        : { path: held.path, text: piece.text, more_from: piece.more }
    }

    if (call.name === "create_session") {
      const directory = args.directory

      if (!directory) throw new Error("directory required")
      const projects = await api.project.list({ archived: false }, options)

      if (!projects.some((project) => project.canonical === directory || project.sandboxes.includes(directory)))
        return { error: "Directory is not a known project or worktree on this server. No session was created." }

      const source = await api.session.get({ sessionID: request.sessionID }, options)
      signal.throwIfAborted()

      const act = { kind: "start" as const, chat: folder(directory), ...(args.title && { words: args.title }) }

      if (!(await this.allowed(act, signal))) return refused

      const created = this.ctx.data.session.create({
        location: { directory },
        title: args.title,
        model: source.model,
        agent: source.agent,
      })

      await created.request

      const opened = await api.session
        .get({ sessionID: created.id }, options)
        .then((session) => this.screen.open(session, signal))
        .then(
          () => true,
          () => false,
        )

      if (opened) request.sessionID = created.id

      return {
        session_id: created.id,
        folder: directory,
        computer: this.screen.computer?.() ?? "this computer",
        opened,
      }
    }

    if (call.name === "open_session") {
      if (!args.session_id) throw new Error("session_id required")
      const session = await api.session.get({ sessionID: args.session_id }, options).catch(() => undefined)

      if (!session) return { error: "No session with that ID on this server. The screen did not move." }

      if (session.time.archived) return { error: "That session is archived. The screen did not move." }
      signal.throwIfAborted()

      const shown = await this.screen.open(session, signal).then(
        () => true,
        () => false,
      )

      if (!shown) return { error: "Desktop did not show that session. The screen did not move." }

      // Later tools in this request default to the session now on screen.
      request.sessionID = session.id

      return { opened: session.title ?? session.id }
    }

    if (call.name === "interrupt_session") {
      const session = await api.session.get({ sessionID }, options)

      if (!(await this.allowed({ kind: "stop", chat: this.named(session) }, signal))) return refused
      await api.session.interrupt({ sessionID }, options)

      return { interrupted: sessionID }
    }

    if (call.name === "send_message") {
      if (!args.text?.trim()) throw new Error("text required")
      const session = await api.session.get({ sessionID }, options)
      signal.throwIfAborted()
      const id = SessionMessage.ID.create()
      const prompt = { sessionID, promptID: id, title: session.title ?? session.id, instruction: args.text }
      // "Send this to the chat": the picture goes as the composer sends one, so the chat's agent sees it too.
      const picture = this.holds.fresh(sessionID, this.picture?.())
      const explained = this.explained.get(sessionID)
      const full = explained === undefined || Date.now() - explained > headerLapse

      if (!(await this.allowed({ kind: "send", chat: this.named(session), words: args.text }, signal))) return refused

      // A talk never lands in the middle of work: a chat that stands still takes this at once, one that works later.
      const delivery = "queue" as const
      // Register before admission: a network failure may still have delivered
      // the prompt. Keep this ID's watch across a dropped call and Rejoin.
      this.replies.sent(prompt)

      const text = formatHandoff({
        instruction: args.text,
        transcript: request.transcript,
        context: `Session ${JSON.stringify(prompt.title)} in project ${JSON.stringify(folder(session.location.directory))}.`,
        full,
      })

      const admission = picture
        ? { sessionID, id, delivery, text, files: [pictureFile(picture)] }
        : { sessionID, id, delivery, text }

      const result = await this.ctx.data.session.prompt(admission).then(
        () => ({ admitted: true }),
        async () => {
          const inbox = await api.session.inbox.list({ sessionID }, options)
          const history = await this.history(sessionID, signal)

          return { admitted: inbox.some((item) => item.id === id) || history.some((message) => message.id === id) }
        },
      )

      if (result.admitted && full) this.explained.set(sessionID, Date.now())

      if (result.admitted && picture) this.holds.sent(sessionID, picture)

      // A chat that asks something takes nothing until it is answered.
      const asks = await chatRequests(api, sessionID, signal).then(
        (found) => found.forms.length + found.permissions.length > 0,
        () => false,
      )

      return {
        ...(asks && { waits_behind: "A question or permission waits in that chat: see list_requests." }),
        ...prompt,
        ...result,
        status: result.admitted ? "Work admitted; its reply will be announced." : "Admission uncertain; do not resend.",
      }
    }

    if (call.name === "list_models") {
      const session = await api.session.get({ sessionID }, options)
      const catalog = await api.model.list({ location: { directory: session.location.directory } }, options)
      const current = session.model

      const models = matchModels(
        catalog.data.filter((model) => model.enabled),
        args.query,
      )

      return {
        session: session.title ?? session.id,
        matches: models.length,
        models: models.slice(0, Math.min(args.limit ?? 20, 50)).map((model) => {
          const selected = current?.providerID === model.providerID && current.id === model.id

          return {
            id: `${model.providerID}/${model.id}`,
            name: model.name,
            provider: model.providerID,
            variants: model.variants.map((variant) => variant.id),
            current: selected,
            current_variant: selected ? current?.variant : undefined,
          }
        }),
      }
    }

    if (call.name === "switch_model") {
      const wanted = args.model?.trim()

      if (!wanted) throw new Error("model required")
      const session = await api.session.get({ sessionID }, options)
      const catalog = await api.model.list({ location: { directory: session.location.directory } }, options)
      const enabled = catalog.data.filter((item) => item.enabled)

      const model =
        enabled.find((item) => `${item.providerID}/${item.id}` === wanted) ??
        enabled.find((item) => `${item.providerID}/${item.id}`.toLowerCase() === wanted.toLowerCase())

      if (!model) return { error: `No model ${wanted}; pass an id from list_models. The model did not change.` }
      const offered = model.variants.map((variant) => variant.id)

      if (args.variant && !offered.includes(args.variant))
        return {
          error: offered.length
            ? `${model.name} has no ${args.variant} variant; it offers ${offered.join(", ")}. The model did not change.`
            : `${model.name} has no variants; omit variant. The model did not change.`,
        }

      // Keep the reasoning variant when the new model offers it too, as the picker does.
      const variant =
        args.variant ??
        (session.model?.variant && offered.includes(session.model.variant) ? session.model.variant : undefined)

      await api.session.switchModel(
        { sessionID, model: { id: model.id, providerID: model.providerID, variant } },
        options,
      )

      return { switched_to: model.name, variant: variant ?? "default", session: session.title ?? session.id }
    }

    if (call.name === "look_at_window") {
      const found = (await this.screen.window?.(signal)) ?? "unavailable"

      if (found === "refused") return { error: "The person did not let you see a window. Do not guess what is there." }

      if (found === "blocked")
        return {
          error:
            "This computer does not let OpenRho see other windows yet; the screen says how to allow it. Do not guess what is there.",
        }

      if (found === "unavailable") return { error: "No window can be seen here. Do not guess what is there." }

      return { window: found.name, image: { data: found.data, mime: found.mime } }
    }

    if (call.name === "look") {
      const [session, messages] = await Promise.all([
        api.session.get({ sessionID }, options),
        api.message.list({ sessionID, limit: 8, order: "desc" }, options),
      ])

      // "May I look?" draws the other windows inside our own: it is not photographed while that question stands, nor
      // when the question came up while the picture was taken.
      const taken = args.picture && !asking() ? await this.screen.capture?.(signal) : undefined
      const image = asking() ? undefined : taken

      const result = {
        page: this.screen.page?.() ?? "OpenRho",
        session: { id: session.id, title: session.title, outcome: session.outcome, time: session.time },
        messages: { data: messageExcerpts(messages.data.toReversed()) },
      }

      if (image) Object.assign(result, { image })

      if (args.picture && !image)
        Object.assign(result, {
          picture_error: asking()
            ? "Not while you are asking which window you may see: that question is on this window."
            : "A picture of this OpenRho window is not available.",
        })

      return result
    }

    if (call.name === "read_session" || call.name === "wait_for_session") {
      if (call.name === "wait_for_session") {
        await api.experimental.session.wait(
          { sessionID },
          { signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]) },
        )
      }

      const [session, messages] = await Promise.all([
        api.session.get({ sessionID }, options),
        api.message.list(
          { sessionID, limit: args.limit ?? 20, order: args.cursor ? undefined : "desc", cursor: args.cursor },
          options,
        ),
      ])

      const observed = this.observed.get(request.id) ?? new Map<string, string[]>()
      observed.set(sessionID, [
        ...(observed.get(sessionID) ?? []),
        ...messages.data
          .filter((message) => message.type === "assistant" && message.time.completed)
          .map((message) => message.id),
      ])
      this.observed.set(request.id, observed)

      return {
        session: { id: session.id, title: session.title, outcome: session.outcome, time: session.time },
        messages: { data: messageExcerpts(messages.data), cursor: messages.cursor },
      }
    }

    throw new Error("Unknown voice tool")
  }
}

/** What one read_file gives the talk: a small model pays for every character it reads. */
const PIECE_CHARS = 6000

/** UTF-8 uses at most four bytes for one character. */
const PIECE_BYTES = PIECE_CHARS * 4

type Piece = { text: string; more?: number; encoding?: "utf-16le" | "utf-16be" }

/**
 * One ranged piece of a text file, through the engine's read, which decides what a link may reach. The range keeps a
 * long file out of this window's memory, and content-range says where the next piece starts.
 */
async function readPiece(input: {
  fetch: (input: string | URL, init?: RequestInit) => Promise<Response>
  http: { url: string; password?: string }
  folder: string
  path: string
  from: number
  /** The encoding the file was read in before, when this is a later piece of it. */
  encoding?: "utf-16le" | "utf-16be"
  signal: AbortSignal
}): Promise<Piece | "missing" | "binary" | "failed" | "past"> {
  const url = new URL(
    `api/fs/read/${input.path.split("/").map(encodeURIComponent).join("/")}`,
    input.http.url.endsWith("/") ? input.http.url : `${input.http.url}/`,
  )

  url.searchParams.set("location[directory]", input.folder)

  const headers = { Range: `bytes=${input.from}-${input.from + PIECE_BYTES - 1}` }

  if (input.http.password)
    Object.assign(headers, { Authorization: `Basic ${authTokenFromCredentials({ password: input.http.password })}` })

  const response = await input.fetch(url, { headers, signal: input.signal }).catch(() => undefined)

  if (!response) return "failed"

  if (response.status === 404) return "missing"

  // A first byte past the end of a file that has bytes is not an empty file.
  if (response.status === 416) return input.from === 0 ? { text: "" } : "past"

  if (!response.ok) return "failed"

  const bytes = new Uint8Array(await response.arrayBuffer())
  // A server that ignores the range sends the file from its start.
  const body = response.status === 200 ? bytes.subarray(Math.min(input.from, bytes.length)) : bytes
  const total =
    totalBytes(response.headers.get("content-range")) ?? (response.status === 200 ? bytes.length : undefined)

  return textPiece(body, input.from, total, input.encoding)
}

/**
 * One piece of text, cut at a whole character. The bytes are read in their own encoding, so a Windows-1252 or UTF-16
 * note is not turned into replacement characters, and the next offset counts the bytes that were really read.
 */
function textPiece(
  body: Uint8Array,
  from: number,
  total: number | undefined,
  known?: "utf-16le" | "utf-16be",
): Piece | "binary" {
  const head = heading(body, from, known)

  if (head.encoding === "utf-16le" || head.encoding === "utf-16be") {
    const start = head.skip + (from % 2)
    const units = utf16Text(head.encoding, body.subarray(start))

    if (units === undefined || !printable(units)) return "binary"
    // A range that starts inside a pair starts after its first unit.
    const whole = units.charCodeAt(0) >= 0xdc00 && units.charCodeAt(0) <= 0xdfff ? units.slice(1) : units
    const cut = clip(whole, 2)
    const skipped = start + (whole.length === units.length ? 0 : 2)
    const used = cut.used || body.length - skipped

    return finish(cut.text, from + skipped + used, total, body.length, whole.length > cut.text.length, head.encoding)
  }

  // A zero byte means binary, unless it is half of a UTF-16 unit (handled above).
  if (body.subarray(head.skip, head.skip + 8192).includes(0)) return "binary"

  // A range that starts inside a character opens on its last bytes; only a start past the file's first byte can be that.
  const start = head.skip + (from > 0 ? continuation(body.subarray(head.skip)) : 0)
  const bytes = body.subarray(start)
  const utf8 = strictUtf8(bytes)
  const text = utf8 ?? new TextDecoder("windows-1252").decode(bytes)

  if (utf8 === undefined && !printable(text)) return "binary"

  const cut = clip(text, utf8 === undefined ? 1 : undefined)

  return finish(
    cut.text,
    from + start + (cut.used || body.length - start),
    total,
    body.length,
    text.length > cut.text.length,
  )
}

type Head = { encoding: "utf-8" | "utf-16le" | "utf-16be"; skip: number }

/** The encoding of a body, from a byte-order mark at the file's start or from the zero bytes UTF-16 leaves. */
function heading(body: Uint8Array, from: number, known?: "utf-16le" | "utf-16be"): Head {
  if (known) return { encoding: known, skip: 0 }

  if (from === 0) {
    if (body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) return { encoding: "utf-8", skip: 3 }

    if (body[0] === 0xff && body[1] === 0xfe) return { encoding: "utf-16le", skip: 2 }

    if (body[0] === 0xfe && body[1] === 0xff) return { encoding: "utf-16be", skip: 2 }
  }

  const pairs = Math.floor(Math.min(body.length, 8192) / 2)

  if (pairs < 2) return { encoding: "utf-8", skip: 0 }
  let even = 0
  let odd = 0

  for (let at = 0; at < pairs * 2; at += 2) {
    if (body[at] === 0) even++

    if (body[at + 1] === 0) odd++
  }

  if (odd >= Math.ceil(pairs / 3) && even * 2 <= odd) return { encoding: "utf-16le", skip: 0 }

  if (even >= Math.ceil(pairs / 3) && odd * 2 <= even) return { encoding: "utf-16be", skip: 0 }

  // A note in Chinese, Japanese or Korean saved as UTF-16 without a BOM has no zero bytes to find it by. Read as
  // single bytes it is not valid UTF-8; read as two-byte units it is letters. A file's encoding is decided at its
  // start, so a later piece is never weighed again.
  if (from === 0) return utf16Guess(body) ?? { encoding: "utf-8", skip: 0 }

  return { encoding: "utf-8", skip: 0 }
}

/**
 * The UTF-16 reading of a body that is not valid UTF-8, when its letters say it is a note and the single-byte
 * reading does not. Only bytes that are not UTF-8 are weighed, so a text that reads as UTF-8 is left as it is.
 */
function utf16Guess(body: Uint8Array): Head | undefined {
  const sample = body.subarray(0, 8192)

  if (strictUtf8(sample) !== undefined) return

  const single = new TextDecoder("windows-1252").decode(sample)
  const singleLetters = letterShare(single)

  // Little-endian first: Windows writes a UTF-16 note that way, and a Japanese note reads as letters both ways.
  for (const encoding of ["utf-16le", "utf-16be"] as const) {
    const text = utf16Text(encoding, sample)

    if (text === undefined || !printable(text)) continue

    const wide = letterShare(text)

    if (wide >= 0.6 && wide >= singleLetters + 0.2) return { encoding, skip: 0 }
  }
}

/** The share of a text that is letters; a note is mostly letters, a single-byte reading of one is not. */
function letterShare(text: string) {
  const sample = text.slice(0, 2048)
  const found = sample.match(/\p{L}/gu)?.length ?? 0

  return sample.length ? found / sample.length : 0
}

/** The text of a UTF-16 body; undefined when it holds an unpaired surrogate, which no note does. */
function utf16Text(encoding: "utf-16le" | "utf-16be", bytes: Uint8Array) {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: true })
  } catch {
    return undefined
  }
}

/** How many bytes a range that starts inside a character opens on before the first whole one. */
function continuation(bytes: Uint8Array) {
  const at = bytes.findIndex((byte) => (byte & 0xc0) !== 0x80)

  // One character leaves at most three continuation bytes, and a whole character follows them.
  return at > 0 && at <= 3 ? at : 0
}

/** The text when every byte is valid UTF-8; undefined when the bytes are some other encoding. */
function strictUtf8(bytes: Uint8Array) {
  try {
    // A range can end inside a character; the decoder holds those bytes back for the next piece.
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true })
  } catch {
    return undefined
  }
}

const CONTROLS = new Set([0x09, 0x0a, 0x0c, 0x0d])

/** A text file holds no control characters but tab, line feed, form feed and carriage return. */
function printable(text: string) {
  for (let at = 0; at < Math.min(text.length, 8192); at++) {
    const code = text.charCodeAt(at)

    if ((code < 0x20 && !CONTROLS.has(code)) || (code >= 0x7f && code <= 0x9f)) return false
  }

  return true
}

/** At most PIECE_CHARS, never half a surrogate pair, with the bytes it used. */
function clip(text: string, width: 1 | 2 | undefined) {
  let piece = text.slice(0, PIECE_CHARS)
  const last = piece.charCodeAt(piece.length - 1)

  if (last >= 0xd800 && last <= 0xdbff) piece = piece.slice(0, -1)

  return { text: piece, used: width === undefined ? new TextEncoder().encode(piece).length : piece.length * width }
}

/** The answer, with the byte the next piece starts at when there is more to read. */
function finish(
  text: string,
  end: number,
  total: number | undefined,
  body: number,
  cut: boolean,
  encoding?: "utf-16le" | "utf-16be",
): Piece {
  const answer: Piece = { text }

  if (encoding) answer.encoding = encoding

  // content-range is not readable across origins, so without it a full window or a cut piece still means more.
  if (total === undefined ? cut || body === PIECE_BYTES : end < total) answer.more = end

  return answer
}

function totalBytes(header: string | null) {
  const slash = header?.lastIndexOf("/") ?? -1

  if (!header || slash < 0) return

  const total = Number(header.slice(slash + 1))

  return Number.isFinite(total) ? total : undefined
}
