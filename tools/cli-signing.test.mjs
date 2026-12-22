import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync, statSync } from "node:fs"

const root = new URL("../", import.meta.url).pathname
const workflow = readFileSync(`${root}.github/workflows/openrho-cli-sign.yml`, "utf8")
const job = (name) => {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  assert.notEqual(start, -1, `job ${name}`)
  const rest = workflow.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z-]+:\n/)
  return next === -1 ? rest : rest.slice(0, next + 1)
}

// The signed CLI is the program people already get from models.rhobear.ai/releases/bin/<version>/, signed. The bytes
// are checked against that version's SHA256SUMS.txt first, so a swapped archive is never signed with our certificate.
test("the workflow signs a published version after checking it against SHA256SUMS.txt", () => {
  const fetch = job("fetch")
  assert.match(fetch, /releases\/bin\/\$VERSION/)
  assert.match(fetch, /\[\[ "\$VERSION" =~ \^\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$ \]\]/, "the version is validated")
  assert.match(fetch, /sha256sum -c SHA256SUMS\.txt --ignore-missing/)
  const runs = workflow.split(/\n\s+run: \|\n/).slice(1).map((block) => block.split(/\n      - /)[0])
  assert.ok(runs.length > 0)
  for (const block of runs) assert.doesNotMatch(block, /\$\{\{\s*inputs\./, "the input reaches a script through env, never pasted into it")
})

test("Windows signing is Azure Artifact Signing over OpenID Connect and only runs where Azure accepts it", () => {
  const win = job("sign-windows")
  assert.match(win, /vars\.OPENRHO_CLI_SIGN == 'windows'/)
  assert.match(win, /github\.ref == 'refs\/heads\/main' \|\| startsWith\(github\.ref, 'refs\/tags\/v'\)/)
  assert.match(win, /id-token: write/)
  assert.match(win, /azure\/trusted-signing-action@[0-9a-f]{40}/)
  assert.match(win, /files-folder-filter: exe/)
  assert.doesNotMatch(win, /secrets\./, "no secret: the credential is the OIDC token")
  assert.match(win, /verify-signature\.ps1 -Path/)
  assert.doesNotMatch(win, /-ReportOnly/, "an unsigned rho.exe fails the job")
})

test("macOS signing uses sign-mac-cli.sh with the five Developer ID secrets", () => {
  const mac = job("sign-macos")
  assert.match(mac, /vars\.OPENRHO_CLI_SIGN == 'macos'/)
  for (const name of ["MAC_DEVID_P12_B64", "MAC_DEVID_P12_PASSWORD", "ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_P8_B64"])
    assert.match(mac, new RegExp(`${name}: \\$\\{\\{ secrets\\.${name} \\}\\}`), name)
  assert.match(mac, /packages\/cli\/script\/sign-mac-cli\.sh/)
})

test("every action is pinned to a commit", () => {
  for (const use of workflow.match(/uses: \S+/g)) assert.match(use, /@[0-9a-f]{40}$/, use)
})

test("sign-mac-cli.sh hardens, notarises, repacks and proves what ships", () => {
  const file = `${root}packages/cli/script/sign-mac-cli.sh`
  assert.equal(existsSync(file), true)
  assert.ok(statSync(file).mode & 0o111, "executable")
  const script = readFileSync(file, "utf8")
  for (const step of ["--options runtime", "--entitlements", "--timestamp", "notarytool submit", "status: Accepted", "hardened runtime", "secure timestamp", "codesign --verify --strict"])
    assert.ok(script.includes(step), step)
  assert.equal(existsSync(`${root}packages/cli/script/mac-entitlements.plist`), true)
  assert.doesNotMatch(readFileSync(`${root}packages/cli/script/mac-entitlements.plist`, "utf8"), /<key>com\.apple\.security\.device\./, "a command-line tool asks for no device access")
})

// macos-26 jobs were never acquired on 2026-12-20 (hosted macOS arm64 capacity), so the signer runs on the GA Apple-silicon image.
test("macOS signing runs on a generally available Apple-silicon image", () => {
  assert.match(job("sign-macos"), /runs-on: macos-15\n/)
})
