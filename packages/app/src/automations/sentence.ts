import type { ExperimentalAutomationCreateInput } from "@openrho/client/promise"

type Trigger = Extract<ExperimentalAutomationCreateInput["trigger"], { type: "at" | "every" | "cron" }>

export type Understood = { trigger: Trigger; task: string }

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]

const PARTS: Record<string, [number, number]> = {
  morning: [9, 0],
  afternoon: [14, 0],
  evening: [18, 0],
  night: [21, 0],
}

const TIME = String.raw`(?:\s+(?:at|around)\s+(\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?|noon|midnight))?`

/** "9", "9 am", "17:30", "noon" as hour and minute. */
function clock(text: string | undefined, fallback: [number, number]): [number, number] | undefined {
  if (!text) return fallback
  const word = text.trim().toLowerCase()

  if (word === "noon") return [12, 0]

  if (word === "midnight") return [0, 0]
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/.exec(word)

  if (!match) return undefined
  const hour = Number(match[1])
  const minute = Number(match[2] ?? 0)

  if (minute > 59 || hour > (match[3] ? 12 : 23) || (match[3] && hour === 0)) return undefined

  return [match[3] ? (hour % 12) + (match[3] === "p" ? 12 : 0) : hour, minute]
}

const pad = (value: number) => String(value).padStart(2, "0")

const cron = (time: [number, number], days: string, date = "*"): Trigger => ({
  type: "cron",
  cron: `${time[1]} ${time[0]} ${date} * ${days}`,
})

type Rule = [RegExp, (match: RegExpExecArray, now: Date) => Trigger | undefined]

const timed =
  (days: (match: RegExpExecArray) => string, at: number, fallback: [number, number] = [9, 0]) =>
  (match: RegExpExecArray) => {
    const time = clock(match[at], fallback)

    return time && cron(time, days(match))
  }

const RULES: Rule[] = [
  [
    new RegExp(String.raw`\b(?:every|each)\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?)\b`, "i"),
    (match) => {
      const count = Number(match[1])
      const unit = match[2].toLowerCase()

      if (!count) return undefined

      return {
        type: "every",
        every: `${count} ${unit.startsWith("m") ? "minutes" : unit.startsWith("h") ? "hours" : "days"}`,
      }
    },
  ],
  [/\b(?:(?:every|each)\s+hour|hourly)\b/i, () => ({ type: "cron", cron: "0 * * * *" })],
  [new RegExp(String.raw`\b(?:(?:every|each)\s+week\s?day|(?:on\s+)?week\s?days)${TIME}`, "i"), timed(() => "1-5", 1)],
  [
    new RegExp(String.raw`\b(?:(?:every|each)\s+weekend|(?:on\s+)?weekends)${TIME}`, "i"),
    timed(() => "0,6", 1, [10, 0]),
  ],
  [
    new RegExp(String.raw`\b(?:every|each)\s+(morning|afternoon|evening|night)${TIME}`, "i"),
    (match) => {
      const usual = PARTS[match[1].toLowerCase()]!
      // "Every evening at 6" is 18:00: the part of the day says which six.
      const said = match[2]
      const time = clock(said, usual)

      if (!time) return undefined

      if (said && usual[0] >= 12 && time[0] < 12 && !/[ap]\.?m|midnight/i.test(said))
        return cron([time[0] + 12, time[1]], "*")

      return cron(time, "*")
    },
  ],
  [
    new RegExp(
      String.raw`\b(?:every|each|on)\s+(${DAYS.join("|")})s?(?:\s+(?:morning|afternoon|evening|night))?${TIME}`,
      "i",
    ),
    timed((match) => String(DAYS.indexOf(match[1].toLowerCase())), 2),
  ],
  [
    new RegExp(String.raw`\b(?:(?:every|each)\s+month|monthly)${TIME}`, "i"),
    (match) => {
      const time = clock(match[1], [9, 0])

      return time && cron(time, "*", "1")
    },
  ],
  [new RegExp(String.raw`\b(?:(?:every|each)\s+week|weekly)${TIME}`, "i"), timed(() => "1", 1)],
  [new RegExp(String.raw`\b(?:(?:every|each)\s+day|daily)${TIME}`, "i"), timed(() => "*", 1)],
  [
    /\bin\s+(\d+)\s*(minutes?|mins?|hours?|hrs?|days?)\b/i,
    (match) => {
      const unit = match[2].toLowerCase()

      return {
        type: "at",
        at: `in ${match[1]} ${unit.startsWith("m") ? "minutes" : unit.startsWith("h") ? "hours" : "days"}`,
      }
    },
  ],
  [
    new RegExp(String.raw`\b(tomorrow|today|tonight)${TIME}`, "i"),
    (match, now) => {
      const word = match[1].toLowerCase()
      const time = clock(match[2], word === "tonight" ? [21, 0] : [9, 0])

      if (!time || (word === "today" && !match[2])) return undefined

      if (word === "tonight" && match[2] && time[0] < 12) time[0] += 12
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (word === "tomorrow" ? 1 : 0))

      return {
        type: "at",
        at: `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}T${pad(time[0])}:${pad(time[1])}`,
      }
    },
  ],
]

/**
 * Reads "Every weekday at 9, sum up my pull requests" without asking a model: when, and what is left to do. Undefined
 * when it finds no time in it, and then a model may read it.
 */
export function understand(sentence: string, now = new Date()): Understood | undefined {
  for (const [pattern, read] of RULES) {
    const match = pattern.exec(sentence)

    if (!match) continue
    const trigger = read(match, now)

    if (!trigger) return undefined

    const task = `${sentence.slice(0, match.index)} ${sentence.slice(match.index + match[0].length)}`
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/^[\s,;:.–-]+|[\s,;:–-]+$/g, "")
      .replace(/^(?:and|then|please)\s+/i, "")

    if (!task) return undefined

    return { trigger, task: task[0].toUpperCase() + task.slice(1) }
  }

  return undefined
}

/** What a model is asked when the sentence is not one we can read ourselves; it answers with one line of JSON. */
export const readingPrompt = (sentence: string, now = new Date()) =>
  `Someone describes a job that should run by itself. Answer with one line of JSON and nothing else:
{"trigger": {"type":"cron","cron":"0 9 * * 1-5"} or {"type":"every","every":"2 hours"} or {"type":"at","at":"2026-10-27T09:00"}, "task": "what to do, in the person's own language, without the time"}
If no time is said, answer {"trigger": null}.
Now it is ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}.
The person wrote: ${JSON.stringify(sentence)}`

export function readAnswer(text: string): Understood | undefined {
  const found = /\{[\s\S]*\}/.exec(text)?.[0]

  if (!found) return undefined

  try {
    const value: unknown = JSON.parse(found)

    if (!value || typeof value !== "object" || !("trigger" in value) || !("task" in value)) return undefined
    const { trigger, task } = value

    if (typeof task !== "string" || !task.trim() || !trigger || typeof trigger !== "object") return undefined

    if ("cron" in trigger && typeof trigger.cron === "string")
      return { trigger: { type: "cron", cron: trigger.cron }, task }

    if ("every" in trigger && typeof trigger.every === "string")
      return { trigger: { type: "every", every: trigger.every }, task }

    if ("at" in trigger && typeof trigger.at === "string") return { trigger: { type: "at", at: trigger.at }, task }
  } catch {
    // Not JSON: not understood.
  }

  return undefined
}

/** A short name for the list, cut at a word. */
export function automationName(task: string) {
  const line = task.split("\n")[0].replace(/[.!]+$/, "")

  if (line.length <= 60) return line

  return `${line.slice(0, 60).replace(/\s+\S*$/, "")}…`
}
