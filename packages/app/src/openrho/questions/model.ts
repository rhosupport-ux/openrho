import type { QuestionListRow } from "@openrho/client/promise"

type Entry = { readonly row: QuestionListRow }

const newest = (a: Entry, b: Entry) => b.row.time.asked - a.row.time.asked

const ended = (entry: Entry) => entry.row.time.answered ?? entry.row.time.changed

/** What the page shows, in its three parts: what waits for the person, what they asked, and what is done. */
export function inOrder<E extends Entry>(entries: readonly E[]) {
  const now = entries.filter((entry) => entry.row.state !== "done")

  return {
    waiting: now
      .filter((entry) => entry.row.by === "chat")
      .sort((a, b) => Number(a.row.state === "saved") - Number(b.row.state === "saved") || newest(a, b)),
    own: now.filter((entry) => entry.row.by === "person").sort(newest),
    done: entries.filter((entry) => entry.row.state === "done").sort((a, b) => ended(b) - ended(a)),
  }
}

/** The other questions of the same card that nobody answered yet: the chat goes on after the last one. */
export const othersOpen = (entry: Entry, entries: readonly Entry[]) =>
  entry.row.group === undefined
    ? 0
    : entries.filter(
        ({ row }) =>
          row.id !== entry.row.id &&
          row.state === "open" &&
          row.group === entry.row.group &&
          row.sessionID === entry.row.sessionID,
      ).length

/** Which one stands open: the one that was pressed, else the one that stood open before, else the first unanswered. */
export function standsOpen(
  waiting: readonly (Entry & { readonly key: string })[],
  pressed: string | undefined,
  before: string | undefined,
) {
  const here = waiting.filter((entry) => entry.row.here)

  if (here.some((entry) => entry.key === pressed)) return pressed
  const open = here.filter((entry) => entry.row.state === "open")

  // A question that comes in while the person writes an answer must not take the box from under their hands.
  if (open.some((entry) => entry.key === before)) return before

  return open[0]?.key
}

/** After an answer the rest of the same card comes first, so its chat goes on soonest. */
export function nextAfter<E extends Entry & { readonly key: string }>(answered: E, waiting: readonly E[]) {
  const open = waiting.filter((entry) => entry.key !== answered.key && entry.row.here && entry.row.state === "open")

  return (
    open.find((entry) => entry.row.group !== undefined && entry.row.group === answered.row.group)?.key ?? open[0]?.key
  )
}
