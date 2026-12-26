import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)

// Compared with the name in the certificate, not with its fingerprint, which changes with every renewal.
const COMPANY = "Sun Sponge, LLC"

const MAC_TEAM = "F7ZKH4JV8X"

const TIMEOUT_MS = 120_000

// The path goes in as a variable, so nothing in it can become a command.
const ASK = `$s = Get-AuthenticodeSignature -LiteralPath $env:OPENRHO_ENGINE_FILE
if ($s.Status -ne 'Valid') { "no: $($s.Status)"; exit }
$s.SignerCertificate.GetNameInfo('SimpleName', $false)`

/**
 * Whether we signed the engine another program put on this computer. Whoever swaps the file could swap a checksum beside
 * it too, so only the signature counts. No answer means no: the app then runs the engine it came with. Linux has no such
 * signature, so an engine there is never taken from another program.
 */
export async function signedByUs(file: string, platform: NodeJS.Platform = process.platform, exec = run) {
  if (platform === "win32") {
    // A PowerShell 7 parent leaves module paths behind that Windows PowerShell cannot load.
    const { PSModulePath: _, ...env } = process.env

    const answer = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ASK], {
      env: { ...env, OPENRHO_ENGINE_FILE: file },
      timeout: TIMEOUT_MS,
      windowsHide: true,
    }).catch(() => undefined)

    return answer?.stdout.toString().trim() === COMPANY
  }

  if (platform === "darwin") {
    const requirement = `=anchor apple generic and certificate leaf[subject.OU] = "${MAC_TEAM}"`

    return exec("/usr/bin/codesign", ["--verify", "--strict", "-R", requirement, file], { timeout: TIMEOUT_MS }).then(
      () => true,
      () => false,
    )
  }

  return false
}
