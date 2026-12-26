export * as ConnectAppTool from "./connect-app.js"

import { ToolFailure } from "@openrho/ai/effect"
import type { Context } from "@openrho/plugin/effect/plugin"
import { Mcp } from "@openrho/schema/mcp"
import { Effect, Schema } from "effect"
import { Form } from "../../form.js"
import { Permission } from "../../permission.js"

export const name = "connect_app"

const names: Record<Mcp.PersonalApp, string> = {
  gmail: "Gmail",
  googlecalendar: "Google Calendar",
  googledrive: "Google Drive",
  slack: "Slack",
  github: "GitHub",
  notion: "Notion",
  canva: "Canva",
}

export const description = `Show the user a card to connect one of their own apps, and wait until they have connected it or said no.
Use this when the job needs the user's Gmail, Google Calendar, Google Drive, Slack, GitHub, Notion or Canva account and no tool you have reaches it, or a tool says that app is not connected. Never give the user a sign-in link yourself, and never ask for a password.
Do not use it for work local tools can do, such as git or the gh command line.`

export const Input = Schema.Struct({
  app: Mcp.PersonalApp.annotate({ description: "The app the job needs" }),
  reason: Schema.optionalKey(Schema.String).annotate({
    description: "What you will do with it, in a few plain words shown to the user",
  }),
})

export const Output = Schema.Struct({
  app: Mcp.PersonalApp,
  status: Schema.Literals(["connected", "skipped"]),
})
export type Output = typeof Output.Type

export const Plugin = {
  id: "openrho.tool.connect-app",
  effect: Effect.fn("ConnectAppTool.Plugin")(function* (ctx: Context) {
    const forms = yield* Form.Service
    const permission = yield* Permission.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false, permission: "question" },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              // It asks the person, so an agent that may not ask questions may not show this either.
              yield* permission
                .assert({ action: "question", resources: ["*"], ...Permission.invocation(context) })
                .pipe(Effect.mapError((error) => new ToolFailure({ message: `Permission denied: ${name}`, error })))

              const app = names[input.app]

              const state = yield* forms
                .ask({
                  sessionID: context.sessionID,
                  title: `Connect ${app}`,
                  metadata: {
                    kind: "connect-app",
                    // Clients that do not draw the card show this form instead, so it says where to go.
                    message: `${input.reason ? `${input.reason}\n\n` : ""}Connect ${app} in the OpenRho app: Marketplace, Connectors.`,
                    app: input.app,
                    ...(input.reason ? { reason: input.reason } : {}),
                    tool: { messageID: context.messageID, id: context.id },
                  },
                  fields: [
                    {
                      key: "status",
                      title: `Connect ${app}`,
                      type: "string",
                      required: true,
                      custom: false,
                      options: [
                        { value: "connected", label: "Done, it is connected" },
                        { value: "skipped", label: "Go on without it" },
                      ],
                    },
                  ],
                })
                .pipe(Effect.orDie)

              if (state.status === "cancelled")
                return yield* new ToolFailure({ message: state.message ?? `The user closed the card for ${app}` })

              const status = state.answer.status === "connected" ? ("connected" as const) : ("skipped" as const)

              return {
                output: { app: input.app, status },
                content:
                  status === "connected"
                    ? `${app} is connected. Go on with the job, using the connector's tools for it.`
                    : `The user chose to go on without ${app}. Do not ask for it again in this job; do what you can without it and say what is left.`,
                metadata: { app: input.app, status },
              }
            }),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
