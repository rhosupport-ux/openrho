import { expect, mock, test } from "bun:test"

const read: unknown[] = []

void mock.module("@openrho/core/rho/session", () => ({
  rhoHome: () => "/rho-home",
  readCloudCredential: async (vault: unknown) => {
    read.push(vault)

    return null
  },
}))
void mock.module("@openrho/core/rho/credential-vault", () => ({
  systemVault: (options?: { home?: string }) => ({ home: options?.home }),
}))
void mock.module("@openrho/core/rho/account", () => ({ sendModelFeedback: async () => {} }))

// On Windows the vault is a file beside `cloud.json`: looked for anywhere else, a signed-in person reads as signed out.
test("reads the sign-in from the vault in rho's own folder, where sign-in wrote it", async () => {
  const { modelFeedback } = await import("./model-feedback")

  expect(await modelFeedback({ model: "our-model", thumb: "up" })).toBe("signed-out")
  expect(read).toEqual([{ home: "/rho-home" }])
})
