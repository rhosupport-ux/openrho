export * as ThisComputerTool from "./this-computer.js"

import type { Context } from "@openrho/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { Environment } from "../../environment/index.js"
import { Mcp } from "../../mcp/index.js"
import { Model } from "../../model.js"
import { RhoPanels } from "../../rho/panels.js"
import { readCloudSession } from "../../rho/session.js"
import { ThisComputer } from "../../rho/this-computer.js"
import { McpTool } from "../mcp.js"

export const name = "this_computer"

export const description = [
  "Checks whether this computer can carry a heavy job: a large language model, or a program for pictures, video, 3D or hours of sound.",
  "Call it before installing or starting such work here, not for ordinary work.",
  "It says how strong the computer is, whether the job fits, and what else the person could use. It forbids nothing.",
].join(" ")

export const Input = Schema.Struct({
  kind: Schema.Literals(ThisComputer.KINDS).annotate({ description: "The kind of work." }),
  fileSize: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite])).annotate({
    description: "For `language_model`: the size of the model's file, with its unit, such as `4.7 GB`.",
  }),
  memory: Schema.optionalKey(Schema.Union([Schema.String, Schema.Finite])).annotate({
    description: "For everything else: the memory the program's own page asks for, with its unit, such as `24 GB`. Never a guess.",
  }),
})

const GraphicsOutput = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  memoryGb: Schema.optionalKey(Schema.Finite),
})

const ComputerOutput = Schema.Struct({
  memoryGb: Schema.Finite,
  freeMemoryGb: Schema.Finite,
  cores: Schema.Finite,
  graphics: GraphicsOutput,
  diskFreeGb: Schema.optionalKey(Schema.Finite),
})

const VerdictOutput = Schema.Struct({
  level: Schema.Literals(["well", "tight", "no", "not_known"]),
  needsGb: Schema.optionalKey(Schema.Finite),
  hasGb: Schema.optionalKey(Schema.Finite),
  graphics: Schema.optionalKey(Schema.Boolean),
})

const OursOutput = Schema.Struct({
  state: Schema.Literals(["ready", "models", "signed_out", "no_tool"]),
  tool: Schema.optionalKey(Schema.String),
  priceUsd: Schema.optionalKey(Schema.Finite),
})

const OwnModelOutput = Schema.Struct({
  provider: Schema.String,
  model: Schema.String,
  name: Schema.String,
})

export const Output = Schema.Struct({
  computer: ComputerOutput,
  verdict: VerdictOutput,
  ours: OursOutput,
  ownModel: Schema.optionalKey(OwnModelOutput),
})

const CONNECTOR = "rhobear"

export const Plugin = {
  id: "openrho.tool.this-computer",
  effect: Effect.fn("ThisComputerTool.Plugin")(function* (ctx: Context) {
    const environment = yield* Environment.Service
    // A session on a paired machine asks about that machine, not this server; the tool stays off there.
    if (environment.id !== Environment.localID) return
    const mcp = yield* Mcp.Service
    const models = yield* Model.Service

    /** The credit left; not told where a plan's calls still pay, or when the account does not answer in time. */
    const left = () =>
      Effect.tryPromise(async () => {
        const credit = (await RhoPanels.credit())?.balanceUsd
        if (credit !== 0) return credit
        return (await RhoPanels.mcp())?.pack?.left ? undefined : credit
      }).pipe(
        Effect.timeout("3 seconds"),
        Effect.orElseSucceed(() => undefined),
      )

    const ways = Effect.fn("ThisComputerTool.ways")(function* (kind: ThisComputer.Kind) {
      const available = yield* models.available().pipe(Effect.orElseSucceed(() => []))
      const listed = yield* mcp.tools().pipe(Effect.orElseSucceed(() => []))
      const offered = ThisComputer.offer(kind, {
        signedIn: readCloudSession() !== null,
        tools: listed
          .filter((tool) => tool.server === CONNECTOR)
          .map((tool) => ({ name: tool.name, ...(tool._meta === undefined ? {} : { meta: tool._meta }) })),
        models: available,
      })
      // The model calls the tool by the name it is registered under, not by the name the connector lists it by.
      const ours = offered.state === "ready" ? { ...offered, tool: McpTool.name(CONNECTOR, offered.tool) } : offered
      // The account is read only when there is something to buy, and a slow cloud never holds the answer up.
      const credit = ours.state === "ready" ? yield* left() : undefined
      const typed = yield* models.available(ThisComputer.MODEL_TYPES).pipe(Effect.orElseSucceed(() => []))
      const own = ThisComputer.ownModel(kind, typed)
      return {
        credit,
        other: { ours, ...(own ? { ownModel: own } : {}) },
      }
    })

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          description,
          input: Input,
          output: Output,
          options: { codemode: { idempotent: true } },
          execute: (input, context) =>
            Effect.gen(function* () {
              const facts = yield* Effect.promise(() => ThisComputer.hardware())
              const verdict = ThisComputer.verdict(
                {
                  kind: input.kind,
                  fileSizeBytes: input.fileSize === undefined ? undefined : ThisComputer.bytes(input.fileSize),
                  memoryBytes: input.memory === undefined ? undefined : ThisComputer.memoryBytes(input.memory),
                },
                facts,
              )
              // A computer that is strong enough needs no other way: nothing is praised, and nothing more is read.
              const { credit, other } =
                verdict.level === "well"
                  ? { credit: undefined, other: { ours: { state: "no_tool" as const } } }
                  : yield* ways(input.kind)
              const result = { computer: facts, verdict, ...other }

              const gb = ThisComputer.gigabytes
              const judged = {
                ...ThisComputer.verdictGigabytes(verdict),
                ...(verdict.graphics ? { graphics: true } : {}),
              }
              const output = {
                computer: {
                  memoryGb: gb(facts.memory.totalBytes),
                  freeMemoryGb: gb(facts.memory.freeBytes),
                  cores: facts.cores,
                  graphics: {
                    ...(facts.graphics?.name ? { name: facts.graphics.name } : {}),
                    ...(facts.graphics?.memoryBytes ? { memoryGb: gb(facts.graphics.memoryBytes) } : {}),
                  },
                  ...(facts.diskFreeBytes ? { diskFreeGb: gb(facts.diskFreeBytes) } : {}),
                },
                verdict: { level: verdict.level, ...judged },
                ...other,
              }

              return {
                output,
                content: ThisComputer.sentence(result),
                // What the card in the chat is drawn from; the credit stands only here, not in what the model reads.
                metadata: {
                  sessionID: context.sessionID,
                  kind: input.kind,
                  verdict: verdict.level,
                  ...judged,
                  ...other,
                  ...(credit === undefined ? {} : { creditUsd: credit }),
                },
              }
            }),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
