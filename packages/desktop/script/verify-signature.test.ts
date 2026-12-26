import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

// The Windows signatures step (.github/workflows/openrho-desktop-build.yml) runs this script. Against a fake signtool:
// each rejection on its own (exit code, publisher, timestamp, a path that matches nothing), report-only, and that the
// proof line is the signing certificate, never the timestamp authority signtool prints after it.
const script = path.join(import.meta.dir, "verify-signature.ps1")

const pwsh = Bun.which("pwsh")

const withPwsh = test.skipIf(!pwsh)

const root = "Microsoft Identity Verification Root Certificate Authority 2020"

const cert = (pad: string, name: string, issuer: string) => [
  `${pad}Issued to: ${name}`,
  `${pad}Issued by: ${issuer}`,
  `${pad}Expires:   Thu Dec 19 2026`,
  `${pad}SHA1 hash: 00`,
  "",
]

function output({ signer = "Sun Sponge, LLC", stamped = true } = {}) {
  const lines = [
    "Verifying: app.exe",
    "",
    "Signing Certificate Chain:",
    ...cert("    ", root, root),
    ...cert("        ", "Microsoft ID Verified CS EOC CA 01", root),
    ...cert("            ", signer, "Microsoft ID Verified CS EOC CA 01"),
  ]

  if (stamped)
    lines.push(
      "The signature is timestamped: Wed Dec 16 20:30:00 2026",
      "Timestamp Verified by:",
      ...cert("    ", root, root),
      ...cert("        ", "Microsoft Public RSA Time Stamping CA 2020", root),
    )
  else lines.push("File is not timestamped.", "")

  return [...lines, "Successfully verified: app.exe", ""].join("\n")
}

async function verify(text: string, opts: { code?: number; extra?: string[]; missing?: boolean } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-verify-"))
  const out = path.join(dir, "out.txt")
  await writeFile(out, text)
  const windows = process.platform === "win32"
  const tool = path.join(dir, windows ? "signtool.cmd" : "signtool")
  const code = opts.code ?? 0
  await writeFile(
    tool,
    windows ? `@type "${out}"\r\n@exit /b ${code}\r\n` : `#!/bin/sh\ncat "${out}"\nexit ${code}\n`,
    {
      mode: 0o755,
    },
  )
  const app = path.join(dir, "app.exe")
  await writeFile(app, "MZ")
  const q = (s: string) => `'${s.replace(/'/g, "''")}'`
  const paths = [app, ...(opts.missing ? [path.join(dir, "missing", "*.exe")] : [])].map(q).join(", ")
  const call = `& ${q(script)} -SignTool ${q(tool)} -Path ${paths} ${(opts.extra ?? []).join(" ")}`
  const proc = Bun.spawn([pwsh!, "-NoProfile", "-NonInteractive", "-Command", call], { stdout: "pipe", stderr: "pipe" })

  const [stdout, stderr, exit] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])

  await rm(dir, { recursive: true, force: true })

  return { exit, out: stdout + stderr }
}

withPwsh("signed by the publisher and timestamped passes, with the signing certificate as proof", async () => {
  const r = await verify(output())
  expect(r.exit).toBe(0)
  expect(r.out).toContain("-> SIGNED")
  expect(r.out).toContain("Signing certificate: Issued to: Sun Sponge, LLC")
})

for (const [name, text, code] of [
  ["wrong publisher", output({ signer: "Someone Else, Inc." }), 0],
  ["no timestamp", output({ stamped: false }), 0],
  ["signtool fails", output(), 1],
] as const) {
  withPwsh(`${name} alone fails`, async () => {
    const r = await verify(text, { code })
    expect(r.exit).not.toBe(0)
    expect(r.out).toContain("NOT SIGNED")
  })
}

withPwsh("a path that matches nothing fails even when another passes", async () => {
  const r = await verify(output(), { missing: true })
  expect(r.exit).not.toBe(0)
  expect(r.out).toContain("no file matches")
})

withPwsh("report-only never fails an unsigned build", async () => {
  const r = await verify("SignTool Error: No signature found.\n", { code: 1, extra: ["-ReportOnly"] })
  expect(r.exit).toBe(0)
  expect(r.out).toContain("report only")
})
