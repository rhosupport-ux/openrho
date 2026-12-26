import { isFallbackTitle } from "@openrho/util/session-title-fallback"
import { sql } from "drizzle-orm"
import { Effect } from "effect"
import type { Database } from "../database/database.js"
import { firstWords } from "./opening.js"

/** How many of a chat's first messages are looked at, as `SessionHistory.firstUserTexts` does. */
const LOOKED_AT = 10

/**
 * Gives every chat without a name the person's first words. Nameless is what the list shows as "New chat": no name, an
 * empty one, or the time stamp of an older version. A chat's place in the list stays.
 */
export const nameByFirstWords = Effect.fn("Session.nameByFirstWords")(function* (
  tx: Pick<Database.Interface["db"], "all" | "run">,
) {
  const rows = yield* tx.all<{ id: string; title: string | null }>(sql`
    SELECT id, title FROM session_v2
    WHERE parent_id IS NULL AND (title IS NULL OR trim(title) = '' OR title LIKE 'New session - %')`)

  for (const row of rows) {
    if (row.title?.trim() && !isFallbackTitle(row.title)) continue
    const said = yield* tx.all<{ text: string | null }>(sql`
      SELECT CASE
        WHEN NOT json_valid(data) THEN NULL
        WHEN json_type(data, '$.text') = 'text' THEN json_extract(data, '$.text')
      END AS text
      FROM session_message WHERE session_id = ${row.id} AND type = 'user' ORDER BY seq LIMIT ${LOOKED_AT}`)
    const title = firstWords(said.flatMap((message) => (message.text === null ? [] : [message.text])))

    if (title) yield* tx.run(sql`UPDATE session_v2 SET title = ${title} WHERE id = ${row.id}`)
  }
})
