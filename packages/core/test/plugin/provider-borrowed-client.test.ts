import { expect, test } from "bun:test"
import path from "path"
import { App } from "@opencode/core/app"
import { ProviderPlugins } from "@opencode/core/plugin/provider"
import { SessionRunnerModel } from "@opencode/core/session/runner/model"
import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/schema/provider"

// Google lets only the apps it lists use a person's AI plan, and an unlisted app can cost that person the feature
// (https://ai.dev/connect). OpenRho is not listed, so it must not sign people in with a listed app's client.
test("OpenRho never signs people in to Google as another app", async () => {
  expect(ProviderPlugins.map((plugin) => plugin.id)).not.toContain("opencode.provider.google-ai-plan")
  const src = path.join(import.meta.dir, "../../src")
  const files = await Array.fromAsync(new Bun.Glob("**/*.ts").scan({ cwd: src }))
  expect(files.length).toBeGreaterThan(100)
  const text = await Promise.all(
    files.map(async (file) => ({ file, body: await Bun.file(path.join(src, file)).text() })),
  )
  expect(
    text
      .filter((item) => /GOCSPX-|apps\.googleusercontent\.com|generative-language\.peruserquota/.test(item.body))
      .map((item) => item.file),
  ).toEqual([])
})

test("a session still on the Google AI Ultra plan says what happened and what still works", () => {
  const message = new SessionRunnerModel.ModelUnavailableError({
    providerID: Provider.ID.make("google-ai-plan"),
    modelID: Model.ID.make("gemini-4-hydrogen"),
  }).message
  expect(message).toContain("no longer offers Google AI Ultra sign-in")
  expect(message).toContain("Gemini API key and your other providers still work")
  expect(message).not.toContain("\n")
})

test("requests to providers name OpenRho, not the project it was forked from", async () => {
  expect(App.useragent(App.make())).toBe("openrho/unknown/unknown/openrho")
  const src = path.join(import.meta.dir, "../../src")
  const wire =
    /(User-Agent|originator|referrer|X-Source|INVOKE-ORIGIN|3rd-Party-Integration|ENTRYPOINT|clientInfo)["']?\s*[:=][^\n]*["'`]opencode|"x-opencode-(session|parent|project|client)/i
  const files = await Array.fromAsync(new Bun.Glob("**/*.ts").scan({ cwd: src }))
  const text = await Promise.all(
    files.map(async (file) => ({ file, body: await Bun.file(path.join(src, file)).text() })),
  )
  expect(text.filter((item) => wire.test(item.body)).map((item) => item.file)).toEqual([])
})
