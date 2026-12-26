import { expect, test } from "bun:test"
import { signedByUs } from "./engine-signature"

const file = "C:\\it's; calc\\openrho-cli.exe"

function windows(stdout: string | Error) {
  const calls: { args: readonly string[]; env?: NodeJS.ProcessEnv }[] = []

  const exec = async (_program: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv }) => {
    calls.push({ args, env: options.env })

    if (stdout instanceof Error) throw stdout

    return { stdout, stderr: "" }
  }

  // SAFETY: signedByUs only awaits stdout of what it calls.
  return { calls, exec: exec as unknown as Parameters<typeof signedByUs>[2] }
}

test.each([
  ["ours", "Sun Sponge, LLC\r\n", true],
  ["another company's valid signature", "Microsoft Corporation\r\n", false],
  ["a name that only contains ours", "Not Sun Sponge, LLC\r\n", false],
  ["no signature", "no: NotSigned\r\n", false],
  ["changed after signing", "no: HashMismatch\r\n", false],
  ["no answer", new Error("timed out"), false],
])("Windows: %s", async (_name, answer, good) => {
  expect(await signedByUs(file, "win32", windows(answer).exec)).toBe(good)
})

test("the path never becomes part of the command", async () => {
  const shell = windows("Sun Sponge, LLC")
  await signedByUs(file, "win32", shell.exec)
  expect(shell.calls[0]?.args.join(" ")).not.toContain("calc")
  expect(shell.calls[0]?.env?.OPENRHO_ENGINE_FILE).toBe(file)
})

test("Linux has no signature to trust", async () => {
  expect(await signedByUs("/x", "linux", windows("Sun Sponge, LLC").exec)).toBe(false)
})
