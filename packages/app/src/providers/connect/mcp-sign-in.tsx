import { createMcpSignIn, type McpSignInFailure } from "@openrho/ui/mcp-sign-in"
import { McpSignInDialog } from "@openrho/ui/mcp-sign-in/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useServerSDK } from "@/runtime/server/client"
import { formatServerError } from "@/runtime/server/errors"

/**
 * Waits for an MCP sign-in that also accepts the redirect URL pasted from the browser, for when the browser
 * cannot reach the machine running the server (SSH, a remote desktop connection, a container).
 */
export function DialogMcpSignIn(props: {
  name: string
  integrationID: string
  attemptID: string
  url: string
  /** The attempt's lifetime in milliseconds, from the server's `time`; the two clocks may disagree. */
  lifetime: number
  location: { directory: string } | undefined
  /** Reloads the MCP server and resource lists once the sign-in succeeded. */
  onSync: () => Promise<void>
  onClose: () => void
}) {
  const language = useLanguage()
  const platform = usePlatform()
  const serverSDK = useServerSDK()
  const attempt = { integrationID: props.integrationID, attemptID: props.attemptID, location: props.location }

  const signIn = createMcpSignIn({
    url: props.url,
    lifetime: props.lifetime,
    status: (signal) => serverSDK.api.integration.oauth.status(attempt, { signal }).then((response) => response.data),
    complete: (code, signal) => serverSDK.api.integration.oauth.complete({ ...attempt, code }, { signal }),
    cancel: () => serverSDK.api.integration.oauth.cancel(attempt),
    sync: props.onSync,
    openExternal: (url) => platform.openExternal(url),
    close: props.onClose,
    message: (error) => formatServerError(error, language.t),
  })

  const failure = (value: McpSignInFailure) => {
    if (value.type === "auth-expired")
      return language.t("provider.connect.status.failed", { error: language.t("provider.connect.oauth.expired") })

    if (value.type === "auth-failed") return language.t("provider.connect.status.failed", { error: value.message })

    if (value.type === "sync-failed")
      return language.t("dialog.mcp.signIn.syncFailed", { name: props.name, error: value.message })

    return language.t("mcp.timedOut", { name: props.name })
  }

  return (
    <McpSignInDialog
      signIn={signIn}
      failure={failure}
      words={{
        title: language.t("dialog.mcp.signIn.finish"),
        back: language.t("dialog.mcp.signIn.back"),
        lost: language.t("dialog.mcp.signIn.lost"),
        openBrowser: language.t("provider.connect.oauth.openBrowser"),
        retry: language.t("common.retry"),
      }}
    />
  )
}
