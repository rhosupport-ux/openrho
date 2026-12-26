import type { QuestionListRow } from "@openrho/client/promise"

/** What a lab page can set and read of the stand-in for the engine's list of questions. */
export type QuestionsLab = {
  rows: QuestionListRow[]
  /** What was sent, in order. */
  sent: { id: string; answer: string[] }[]
  /** The next answer is refused, as when another device was first. */
  changedOnce?: boolean
  /** The next write does not reach the engine. */
  lostOnce?: boolean
}

type Body = { questions?: string[]; revision?: number; answer?: string[] }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** Answers the four routes as the engine does, on the rows a test put on window. */
export function questionsLab(method: string, url: URL, body: Body): Response | undefined {
  // SAFETY: only component tests and stories set this fixture; the real app talks to the engine.
  const lab = (window as Window & { openrhoQuestions?: QuestionsLab }).openrhoQuestions
  const route = /^\/api\/question(?:\/([^/]+?)(\/answer)?)?$/.exec(url.pathname)

  if (!route) return undefined
  if (!lab) return json({ data: [] })

  if (method === "GET") {
    const all = url.searchParams.get("done") === "true"

    return json({ data: lab.rows.filter((row) => all || row.state !== "done") })
  }

  if (lab.lostOnce) {
    lab.lostOnce = false
    throw new TypeError("Failed to fetch")
  }

  if (!route[1]) {
    const saved = (body.questions ?? []).map((words, index) => {
      const same = lab.rows.find((row) => row.by === "person" && row.words === words)
      const time = { asked: Date.now(), changed: Date.now() }

      if (same) {
        delete same.answer
        delete same.answeredBy

        return Object.assign(same, { state: "open", time, revision: same.revision + 1 })
      }
      const row: QuestionListRow = {
        id: `que_own_${lab.rows.length + index}`,
        revision: 0,
        state: "open",
        by: "person",
        words,
        multiple: false,
        ownWords: true,
        here: true,
        time,
      }

      return row
    })
    lab.rows = [...lab.rows.filter((row) => !saved.includes(row)), ...saved]

    return json({ data: saved })
  }

  const row = lab.rows.find((item) => item.id === route[1])

  if (!row) return json({ _tag: "QuestionNotFoundError", id: route[1], message: "Not on the list any more." }, 404)

  if (method === "DELETE") {
    lab.rows = lab.rows.filter((item) => item !== row)

    return new Response(null, { status: 204 })
  }

  if (lab.changedOnce || row.revision !== body.revision) {
    lab.changedOnce = false
    row.revision++

    return json({ _tag: "QuestionChangedError", question: row, message: "It changed." }, 409)
  }
  lab.sent.push({ id: row.id, answer: body.answer ?? [] })
  Object.assign(row, { answer: body.answer, state: "saved", revision: row.revision + 1 })
  row.time = { ...row.time, changed: Date.now(), answered: Date.now() }
  const card = lab.rows.filter((item) => item === row || (item.group !== undefined && item.group === row.group))

  if (card.every((item) => item.state !== "open")) card.forEach((item) => (item.state = "done"))

  return json({ data: row })
}
