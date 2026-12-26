import { intro, outro, spinner } from "@clack/prompts"
import { older } from "@openrho/client/effect/service"
import { Effect, Option } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { Updater } from "../../services/updater"
import { OPENRHO_VERSION } from "../../version"
import { handlePromptErrors } from "../../ui/prompt"
import { stripVTControlCharacters } from "node:util"

export default Runtime.handler(
  Commands.commands.upgrade,
  Effect.fn("cli.upgrade")(
    function* (input) {
      intro("Upgrade")
      const updater = yield* Updater.Service
      const method = Option.getOrElse(input.method, () => "curl" as const)
      const asked = Option.getOrUndefined(input.target)?.replace(/^v/, "")
      const version = asked ?? (yield* updater.latest(method))
      // A version that was asked for is installed even when it is older; "the newest" never goes back.
      if (version === OPENRHO_VERSION || (!asked && older(version, OPENRHO_VERSION)))
        return outro(`rho ${OPENRHO_VERSION} is already the newest.`)
      const progress = spinner()
      progress.start(`Installing rho ${version}`)
      yield* updater.upgrade(method, version).pipe(Effect.tapError(() => Effect.sync(() => progress.stop("Stopped"))))
      progress.stop(`Updated rho ${OPENRHO_VERSION} → ${version}`)
      outro("What is new: https://rhobear.ai/news.txt")
    },
    (effect) =>
      handlePromptErrors(
        effect.pipe(
          Effect.mapError((error) =>
            error instanceof Updater.UpgradeError ? new Error(formatUpgradeError(error), { cause: error }) : error,
          ),
        ),
      ),
  ),
)

function formatUpgradeError(error: Updater.UpgradeError) {
  const clean = (value: string) => stripVTControlCharacters(value).replaceAll("\r", "").trim()
  const line = (value: string) => clean(value).replace(/\s+/g, " ")
  const detail = wrap(clean(error.detail), Math.max(24, (process.stdout.columns ?? 80) - 7)).join("\n")
  return [
    line(error.title),
    "",
    detail,
    ...(error.command ? ["", field("Command", line(error.command))] : []),
    field("Retry", line(error.retry)),
  ].join("\n")
}

function field(label: string, value: string) {
  const prefix = label.padEnd(9)
  const width = Math.max(24, Math.min(61, (process.stdout.columns ?? 80) - prefix.length - 10))
  const lines = wrap(value, width)
  return lines.map((line, index) => `${index === 0 ? prefix : " ".repeat(prefix.length)}${line}`).join("\n")
}

function wrap(value: string, width: number) {
  return value.split("\n").flatMap((source) => {
    if (source.length <= width) return [source]
    return source.split(/\s+/).reduce<string[]>((result, word) => {
      const index = result.length - 1
      if (index < 0 || result[index].length + word.length + 1 > width) result.push(word)
      else result[index] += ` ${word}`
      return result
    }, [])
  })
}
