export * as QuestionLetter from "./letter.js"

import type { QuestionList as Question } from "@openrho/schema/question-list"

/** On a message that carries answers from the list: the questions they belong to. */
export const answersKey = "openrho/answers"

/** The question stands above its answer: one that comes hours later still says what it is about. */
export const write = (rows: ReadonlyArray<Question.Row>) =>
  rows.map((row) => `${row.words.replace(/^/gm, "> ")}\n\n${(row.answer ?? []).join(", ")}`).join("\n\n")

/** What the person said in such a message, without the questions above it: those are the agent's own words. */
export const answered = (message: { readonly text: string; readonly metadata?: Record<string, unknown> }) =>
  message.metadata?.[answersKey] === undefined ? message.text : message.text.replace(/^>.*$/gm, "")
