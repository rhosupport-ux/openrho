// Asks whether the person at the computer is its owner, before a password leaves the safe for the clipboard.
import { execFile } from "node:child_process"
import type { BrowserWindow } from "electron"

/** Windows Hello through the system's own consent window. Prints its answer: Verified, Canceled, DeviceNotPresent ... */
const HELLO = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$wait = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
$task = $wait.MakeGenericMethod([Windows.Security.Credentials.UI.UserConsentVerificationResult]).Invoke($null, @([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:OPENRHO_REASON)))
$task.Wait()
$task.Result.ToString()
`

function hello(reason: string) {
  return new Promise<string>((resolve) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(HELLO, "utf16le").toString("base64")],
      { windowsHide: true, timeout: 120_000, env: { ...process.env, OPENRHO_REASON: reason } },
      (error, output) => resolve(error ? "Failed" : output.trim()),
    ),
  )
}

/** The computer's own check where it has one; else a question in a window of the system's, which no page can click. */
export async function confirmPerson(win: BrowserWindow | undefined, text: { readonly reason: string; readonly yes: string; readonly no: string }) {
  const { dialog, systemPreferences } = await import("electron")

  if (process.platform === "darwin" && systemPreferences.canPromptTouchID())
    return systemPreferences.promptTouchID(text.reason).then(
      () => true,
      () => false,
    )

  if (process.platform === "win32") {
    const said = await hello(text.reason)

    if (said === "Verified") return true

    if (said === "Canceled" || said === "RetriesExhausted") return false
  }

  const question = { type: "question" as const, message: text.reason, buttons: [text.yes, text.no], defaultId: 1, cancelId: 1, noLink: true }
  const { response } = await (win ? dialog.showMessageBox(win, question) : dialog.showMessageBox(question))

  return response === 0
}
