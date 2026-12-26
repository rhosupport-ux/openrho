// Main's line to the page script: one per page, for a pane tab and for the sign-in window alike.
import { Option, Schema } from "effect"
import type { Cdp } from "../cdp"
import { PASSWORD_HOOK, PASSWORD_WORLD, passwordScript, type PageReport } from "./page-script"

const Report = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ type: Schema.Literal("fields"), username: Schema.Boolean, password: Schema.Boolean, code: Schema.Boolean }),
    Schema.Struct({ type: Schema.Literal("sent"), path: Schema.String, username: Schema.String, password: Schema.String, own: Schema.Boolean }),
    Schema.Struct({ type: Schema.Literal("typed") }),
    Schema.Struct({ type: Schema.Literal("named"), path: Schema.String, username: Schema.String }),
  ]),
)

const Fields = Schema.Struct({ username: Schema.Boolean, password: Schema.Boolean })

/**
 * `more`: the page shows a step we have no name for; `puzzle`: it is a captcha's own frame. `refused`: it says the
 * sign-in did not work. `signed`: it shows the account open. `left`: a way out of the account the person can see.
 * `pending`: it speaks of a step that is still to come.
 */
const Looked = Schema.Struct({
  username: Schema.Boolean,
  password: Schema.Boolean,
  code: Schema.Boolean,
  more: Schema.Boolean,
  puzzle: Schema.Boolean,
  refused: Schema.Boolean,
  signed: Schema.Boolean,
  /** A way out of the account the person can see. */
  left: Schema.Boolean,
  pending: Schema.Boolean,
})

const decode = Schema.decodeUnknownOption(Report)

/** One document's script. `origin` is Chromium's own word for that document, and the calls reach that document alone. */
export type PasswordDocument = {
  readonly id: number
  readonly origin: string
  readonly look: () => Promise<typeof Looked.Type | undefined>
  readonly fill: (username: string, password: string) => Promise<typeof Fields.Type | undefined>
  readonly send: () => Promise<boolean>
  readonly wipe: () => Promise<void>
}

export function linkPasswords(cdp: Cdp, heard: (report: PageReport, from: PasswordDocument) => void, gone?: (document: PasswordDocument) => void) {
  const report = `_${crypto.randomUUID().replaceAll("-", "")}`
  const documents = new Map<number, PasswordDocument>()

  // Values travel as arguments, never inside a script's text. A document that is gone answers undefined.
  const call = <S extends Schema.Codec<unknown>>(id: number, method: string, args: readonly string[], result: S) =>
    cdp
      .send("Runtime.callFunctionOn", {
        executionContextId: id,
        functionDeclaration: `function (...args) { return ${PASSWORD_HOOK}[${JSON.stringify(method)}](...args) }`,
        arguments: args.map((value) => ({ value })),
        returnByValue: true,
      })
      .then(
        (answer) => (answer.exceptionDetails ? undefined : Option.getOrUndefined(Schema.decodeUnknownOption(result)(answer.result.value))),
        () => undefined,
      )

  // Only the page's own session is heard: a frame of another site has a session of its own.
  const offs = [
    cdp.on("Runtime.executionContextCreated", ({ context }, sessionID) => {
      if (sessionID || context.name !== PASSWORD_WORLD) return
      const id = context.id
      documents.set(id, {
        id,
        origin: context.origin,
        look: () => call(id, "look", [], Looked),
        fill: (username, password) => call(id, "fill", [username, password], Fields),
        send: () => call(id, "send", [], Schema.Boolean).then((sent) => sent === true),
        wipe: () => call(id, "wipe", [], Schema.Unknown).then(() => undefined),
      })
    }),
    cdp.on("Runtime.executionContextDestroyed", ({ executionContextId }, sessionID) => {
      const document = sessionID ? undefined : documents.get(executionContextId)

      if (!document) return
      documents.delete(executionContextId)
      gone?.(document)
    }),
    cdp.on("Runtime.executionContextsCleared", (_event, sessionID) => {
      if (sessionID) return
      const ended = Array.from(documents.values())
      documents.clear()
      ended.forEach((document) => gone?.(document))
    }),
    cdp.on("Runtime.bindingCalled", (event, sessionID) => {
      if (sessionID || event.name !== report || event.payload.length > 8_192) return
      const from = documents.get(event.executionContextId)
      const said = Option.getOrUndefined(decode(event.payload))

      if (from && said) heard(said, from)
    }),
  ]

  return {
    /** Before the page's first document, so its world is there for each one. */
    attach: () =>
      Promise.all([
        cdp.send("Runtime.addBinding", { name: report, executionContextName: PASSWORD_WORLD }),
        cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: passwordScript(report), worldName: PASSWORD_WORLD, runImmediately: true }),
      ]).then(() => undefined),
    alive: (document: PasswordDocument) => documents.get(document.id) === document,
    /** The live documents: the page's, and those of its frames of the same site, whose script answers nothing. */
    documents: () => Array.from(documents.values()),
    dispose: () => offs.forEach((off) => off()),
  }
}
