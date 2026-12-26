import { nameByFirstWords } from "../../session/first-words.js"
import type { DatabaseMigration } from "../migration.js"

/**
 * Before 2.6.0 a slow computer lost every name a model made, so all its chats stand in the list as "New chat". They get
 * what a chat of today starts with: the person's first words. The next message still gives them a real name. Chats
 * that are brought in from an older version later get theirs in `V1Migration`.
 */
const migration: DatabaseMigration.Imperative = {
  id: "20261225024900_first_words_as_name",
  up: (tx) => nameByFirstWords(tx),
}

export default migration
