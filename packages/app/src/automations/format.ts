import type { AutomationInfo, AutomationRun, AutomationUsage } from "@openrho/client/promise"
import { Automation } from "@openrho/schema/automation"
import { Cron, Option, Result } from "effect"
import type { useLanguage } from "@/runtime/i18n/language"

type Language = ReturnType<typeof useLanguage>

/** A full hour is said without its minutes, as people write it: 9 AM. A 24-hour clock keeps them. */
const plain = (time: string) => time.replace(/:00(?=\s?[AP]M)/i, "")

/**
 * Splits a schedule label into before / time / after so the wall-clock time can show the timezone in a tooltip.
 * Intervals like "Every hour" or event triggers don't carry a wall-clock time and return undefined.
 */
export function triggerTimeSpan(
  row: AutomationInfo,
  label: string,
): { before: string; time: string; after: string } | undefined {
  if (row.trigger.type === "event" || row.trigger.type === "every") return

  if (row.trigger.type === "at") return { before: "", time: label, after: "" }

  // Match wall-clock time such as "10:00 AM", "9:00 AM", "14:30", or ":05".
  const match = label.match(/(\d{1,2}(?::\d{2})?\s?[AP]M|\d{1,2}:\d{2}|:\d{2})/i)

  if (!match || match.index === undefined) return { before: "", time: label, after: "" }

  return {
    before: label.slice(0, match.index),
    time: match[0],
    after: label.slice(match.index + match[0].length),
  }
}

type Timed = {
  trigger:
    | { type: "at"; at: string; tz?: string }
    | { type: "every"; every: string; tz?: string }
    | { type: "cron"; cron: string; tz?: string }
    | { type: "event"; server: string; event: string; tz?: string }
  tz: string
  nextDueAt?: number
}

type Scheduled = Timed & Pick<AutomationInfo, "expires">

/** The next three slots in the automation's zone, stopping at its expiry. */
export function nextRuns(row: Scheduled): number[] {
  const first = row.nextDueAt

  if (first === undefined) return []
  const beforeExpiry = (at: number) => row.expires === undefined || at <= row.expires
  const trigger = row.trigger

  if (trigger.type === "at") return beforeExpiry(first) ? [first] : []

  if (trigger.type === "event") return []

  if (trigger.type === "every") {
    const every = Automation.durationMillis(trigger.every)

    if (Option.isNone(every)) return []

    return [0, 1, 2].flatMap((step) => {
      const at = first + step * every.value

      return beforeExpiry(at) ? [at] : []
    })
  }

  const parsed = Cron.parse(trigger.cron, row.tz)

  if (Result.isFailure(parsed)) return [first].filter(beforeExpiry)
  const cronNext = Option.liftThrowable(Cron.next)

  const following = (at: number, remaining: number): number[] => {
    if (!remaining) return []
    const next = cronNext(parsed.success, new Date(at))

    if (Option.isNone(next)) return []
    const value = next.value.getTime()

    if (!beforeExpiry(value)) return []

    return [value, ...following(value, remaining - 1)]
  }

  return [first, ...following(first, 2)].filter(beforeExpiry)
}

/** A waiting timer's remaining time, with hours retained: 0:24, 4:05, 1:01:00. */
export function countdown(at: number, now: number) {
  const seconds = Math.max(0, Math.ceil((at - now) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = String(seconds % 60).padStart(2, "0")

  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`
}

export function triggerLabel(row: Timed, language: Language) {
  const trigger = row.trigger

  switch (trigger.type) {
    case "at":
      return language.t("automations.trigger.at", { date: wallClock(trigger.at, row, language) })
    case "every":
      return language.t("automations.trigger.every", { interval: trigger.every.replace(/^1 /, "") })
    case "cron":
      return describeCron(trigger.cron, language) ?? trigger.cron
    case "event":
      return language.t("automations.trigger.event", { event: trigger.event, server: trigger.server })
  }
}

// Covers the shapes people ask for ("every weekday at 9"). Anything else keeps its cron text.
function describeCron(cron: string, language: Language) {
  const parsed = Cron.parse(cron)

  if (Result.isFailure(parsed)) return
  const minutes = [...parsed.success.minutes]
  const hours = [...parsed.success.hours]
  const weekdays = [...parsed.success.weekdays].toSorted((a, b) => a - b)

  if (parsed.success.days.size || parsed.success.months.size) return

  if (minutes.length === 1 && hours.length === 1) {
    const time = plain(
      new Intl.DateTimeFormat(language.intl(), {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      }).format(Date.UTC(2000, 0, 1, hours[0], minutes[0])),
    )

    if (!weekdays.length) return language.t("automations.trigger.daily", { time })

    if (weekdays.join() === "1,2,3,4,5") return language.t("automations.trigger.weekdays", { time })

    if (weekdays.join() === "0,6") return language.t("automations.trigger.weekends", { time })

    const day = new Intl.DateTimeFormat(language.intl(), { weekday: "long", timeZone: "UTC" })
    // 2 January 2000 was a Sunday, cron's day 0.
    const days = new Intl.ListFormat(language.intl()).format(weekdays.map((d) => day.format(Date.UTC(2000, 0, 2 + d))))

    return language.t("automations.trigger.days", { days, time })
  }

  if (weekdays.length) return

  if (hours.length) {
    const step = hours[1]! - hours[0]!

    // Evenly spaced across the whole day; `0 9-17 * * *` keeps its cron text.
    if (
      minutes.length !== 1 ||
      hours.length < 2 ||
      hours.length * step !== 24 ||
      !hours.every((hour, index) => hour === hours[0]! + index * step)
    )
      return

    const minute = String(minutes[0]).padStart(2, "0")

    if (step === 1) return language.t("automations.trigger.hourly", { minute })

    return language.t("automations.trigger.hours", { count: step, minute })
  }

  if (minutes.length === 1)
    return language.t("automations.trigger.hourly", { minute: String(minutes[0]).padStart(2, "0") })

  const step = minutes[1]! - minutes[0]!

  // Evenly spaced across the whole hour; `0,15,30 * * * *` skips :45 and keeps its cron text.
  if (minutes.length * step === 60 && minutes.every((minute, index) => minute === index * step))
    return language.t("automations.trigger.minutes", { count: step })
}

function wallClock(at: string, row: Timed, language: Language) {
  if (row.nextDueAt) return formatDate(row.nextDueAt, row.tz, language)

  // A wall-clock time without an offset is already in the automation's zone, so show it as written.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(at)) return formatDate(Date.parse(`${at}Z`), "UTC", language)

  const instant = Date.parse(at)

  return Number.isNaN(instant) ? at : formatDate(instant, row.tz, language)
}

export function formatDate(at: number, timeZone: string, language: Language) {
  return new Date(at).toLocaleString(language.intl(), { dateStyle: "medium", timeStyle: "short", timeZone })
}

/**
 * "Missed at 9:00 AM, ran at 11:20 AM": a run that came late says when it was due and when it ran, in the
 * automation's zone. The day joins in when the two fell on different ones. Undefined for a run that came on time, or
 * one whose engine kept no due time.
 */
export function lateRunSentence(
  row: Pick<AutomationInfo, "lastOutcome" | "lastDueAt" | "lastRunAt" | "tz">,
  language: Language,
): string | undefined {
  if (row.lastOutcome !== "late" || row.lastDueAt === undefined || row.lastRunAt === undefined) return

  const zone = { timeZone: row.tz }
  const clock = new Intl.DateTimeFormat(language.intl(), { ...zone, hour: "numeric", minute: "2-digit" })
  const day = new Intl.DateTimeFormat(language.intl(), { ...zone, month: "short", day: "numeric" })
  const due = new Date(row.lastDueAt)
  const ran = new Date(row.lastRunAt)
  const sameDay = day.format(due) === day.format(ran)
  const when = (at: Date) => (sameDay ? clock.format(at) : `${day.format(at)}, ${clock.format(at)}`)

  return language.t("automations.late", { due: when(due), ran: when(ran) })
}

export function relativeTime(at: number, language: Language) {
  const format = new Intl.RelativeTimeFormat(language.intl(), { numeric: "auto" })
  const seconds = (at - Date.now()) / 1000
  const minutes = seconds / 60
  const hours = minutes / 60

  if (Math.abs(seconds) < 60) return format.format(0, "second")

  if (Math.abs(minutes) < 60) return format.format(Math.round(minutes), "minute")

  if (Math.abs(hours) < 24) return format.format(Math.round(hours), "hour")

  return format.format(Math.round(hours / 24), "day")
}

/** "in 12 minutes", "5 PM", "tomorrow, 9 AM", "Fri, Jan 2, 9 AM": the next run, as near as it is. */
export function nextTime(at: number, language: Language, now = new Date()) {
  if (at - now.getTime() < 60 * 60_000) return relativeTime(at, language)
  const date = new Date(at)

  // "9 AM", like the sentence beside it, and "9:30 AM".
  const clock: Intl.DateTimeFormatOptions = {
    hour: "numeric",
    minute: date.getMinutes() ? "2-digit" : undefined,
  }

  const time = date.toLocaleTimeString(language.intl(), clock)
  const days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)

  if (days === 0) return time

  if (days === 1)
    return `${new Intl.RelativeTimeFormat(language.intl(), { numeric: "auto" }).format(1, "day")}, ${time}`

  return date.toLocaleString(language.intl(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...clock,
  })
}

// "5m", "2h", "3d": how long until the next run, for the list's chip.
export function shortDuration(at: number, language: Language) {
  const minutes = Math.max(1, Math.round((at - Date.now()) / 60_000))

  const [value, unit] =
    minutes < 60
      ? [minutes, "minute"]
      : minutes < 1440
        ? [Math.round(minutes / 60), "hour"]
        : [Math.round(minutes / 1440), "day"]

  return new Intl.NumberFormat(language.intl(), { style: "unit", unit, unitDisplay: "narrow" }).format(value)
}

export function statusLabel(row: AutomationInfo, t: Language["t"]) {
  if (row.status === "paused" && row.lastOutcome === "failed") return t("automations.status.failed")

  // A one-shot is done as soon as it starts, so its row can be done and stopped at once.
  if (row.status !== "active" && row.lastOutcome === "stopped") return t("openrho.autos.stopped")

  if (row.status === "done" && row.lastOutcome === "expired") return t("automations.status.expired")

  return t(`automations.status.${row.status}`)
}

/** Money as people read it here: two decimals, and "less than a cent" below half a cent. */
export function spentMoney(value: number, language: Language) {
  const usd = new Intl.NumberFormat(language.intl(), { style: "currency", currency: "USD" })

  return value < 0.005 ? `<${usd.format(0.01)}` : usd.format(value)
}

/** Tokens the way a person reads them: 128K, 1.2M. */
export function spentTokens(count: number, language: Language) {
  return new Intl.NumberFormat(language.intl(), { notation: "compact", maximumFractionDigits: 1 }).format(count)
}

/**
 * What a run spent, in our words: its cost when it has a price, its tokens when it does not, and undefined when nobody
 * could count it (a run still answering, or one whose chat is gone).
 */
export function spentText(usage: AutomationUsage | undefined, language: Language): string | undefined {
  if (!usage) return undefined

  if (usage.cost > 0) return spentMoney(usage.cost, language)

  const tokens =
    usage.tokens.input +
    usage.tokens.output +
    usage.tokens.reasoning +
    usage.tokens.cache.read +
    usage.tokens.cache.write

  if (tokens === 0) return language.t("openrho.autos.spent.none")

  return language.t("openrho.autos.spent.tokens", { count: spentTokens(tokens, language) })
}

/** What every run spent together, or that nobody can say because a run was not counted. */
export function totalText(
  total: AutomationUsage | undefined,
  unknown: number,
  runs: number,
  language: Language,
  earlier = 0,
  /** The newest run's chat still answers, so that run has nothing to count yet. */
  counting = false,
): string {
  // What ran before costs were kept is named, never folded into a total that claims every run.
  if (earlier > 0 && runs <= earlier) return language.t("openrho.autos.spent.before")

  if (counting && unknown === 1) return language.t("openrho.autos.spent.running")

  if (unknown > 0 || !total) return language.t("openrho.autos.spent.unknown")

  return language.t(earlier > 0 ? "openrho.autos.spent.since" : "openrho.autos.spent.total", {
    runs: language.plural("automations.runCount", runs - earlier),
    amount: spentText(total, language) ?? language.t("openrho.autos.spent.none"),
  })
}

/** What came of a run, in a word. */
export function outcomeText(run: AutomationRun, t: Language["t"]) {
  return t(`openrho.autos.outcome.${run.outcome}`)
}

const rank = { active: 0, paused: 1, done: 2 }

export function compareAutomations(a: AutomationInfo, b: AutomationInfo) {
  return (
    rank[a.status] - rank[b.status] ||
    (a.status === "active" ? (a.nextDueAt ?? Infinity) - (b.nextDueAt ?? Infinity) : 0) ||
    b.time.updated - a.time.updated
  )
}
