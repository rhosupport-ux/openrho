import { expect, test } from "bun:test"
import { Env } from "../src/env"

test("session environment omits server credentials", () => {
  const previousPassword = process.env.OPENRHO_PASSWORD
  const previousLegacyPassword = process.env.OPENRHO_SERVER_PASSWORD
  const previousValue = process.env.OPENRHO_SESSION_ENV_TEST
  process.env.OPENRHO_PASSWORD = "password"
  process.env.OPENRHO_SERVER_PASSWORD = "legacy"
  process.env.OPENRHO_SESSION_ENV_TEST = "included"

  const environment = Env.session()

  if (previousPassword === undefined) delete process.env.OPENRHO_PASSWORD
  else process.env.OPENRHO_PASSWORD = previousPassword
  if (previousLegacyPassword === undefined) delete process.env.OPENRHO_SERVER_PASSWORD
  else process.env.OPENRHO_SERVER_PASSWORD = previousLegacyPassword
  if (previousValue === undefined) delete process.env.OPENRHO_SESSION_ENV_TEST
  else process.env.OPENRHO_SESSION_ENV_TEST = previousValue

  expect(environment.OPENRHO_PASSWORD).toBeUndefined()
  expect(environment.OPENRHO_SERVER_PASSWORD).toBeUndefined()
  expect(environment.OPENRHO_SESSION_ENV_TEST).toBe("included")
})
