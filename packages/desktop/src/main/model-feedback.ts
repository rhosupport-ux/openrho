import type { ModelFeedback } from "@openrho/core/rho/account"

/** Sends with the RHOBEAR sign-in this computer has; the window never sees it. */
export async function modelFeedback(feedback: ModelFeedback) {
  // Loaded here, after startup has set the XDG directories core reads its paths from.
  const { readCloudCredential, rhoHome } = await import("@openrho/core/rho/session")
  const { systemVault } = await import("@openrho/core/rho/credential-vault")
  const { sendModelFeedback } = await import("@openrho/core/rho/account")
  const session = await readCloudCredential(systemVault({ home: rhoHome() }))

  if (!session) return "signed-out" as const
  await sendModelFeedback(session, feedback)

  return "sent" as const
}
