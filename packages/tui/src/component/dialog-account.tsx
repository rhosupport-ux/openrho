import { createMemo } from "solid-js"
import { openUrl } from "@opencode/util/open"
import { DialogSelect } from "../ui/dialog-select"
import { useDialog } from "../ui/dialog"
import { useData } from "../context/data"
import { useLocation } from "../context/location"
import { useLocal } from "../context/local"
import { DialogIntegration } from "./dialog-integration"
import { DialogModel, openAfterSignIn } from "./dialog-model"
import { rhoProviderName } from "./rho-look"
import { useToast, type ToastContext } from "../ui/toast"

export const RHO_BUY_PAGE = "https://api.rhobear.ai/buy/api"

/** The browser said no: the buy page stays reachable, as text the reader can select and copy. */
export function showBuyPageUnreachable(toast: ToastContext) {
  toast.show({
    variant: "error",
    title: "Could not open the browser",
    message: `Add credit at ${RHO_BUY_PAGE}`,
  })
}

/** Whether this computer is signed in to RHOBEAR: a working credential on the rhobear integration. */
export function useRhoSignedIn() {
  const data = useData()
  const location = useLocation()
  return createMemo(() =>
    (data.location.integration.list(location.ref) ?? [])
      .find((item) => item.id === "rhobear")
      ?.connections.some((connection) => connection.type === "credential" && !connection.status),
  )
}

// What /account shows once you are signed in: your credit, your RHOBEAR models, and the way out. Signed out, /account
// opens the sign-in choices instead.
export function DialogAccount() {
  const data = useData()
  const location = useLocation()
  const local = useLocal()
  const dialog = useDialog()
  const toast = useToast()
  const providers = createMemo(() =>
    (data.location.provider.list(location.ref) ?? []).filter((item) => item.integrationID === "rhobear"),
  )
  const credit = createMemo(() => providers().map((item) => rhoProviderName(item.name).credit).find(Boolean))
  const models = createMemo(
    () =>
      (data.location.model.list(location.ref) ?? []).filter((model) =>
        providers().some((provider) => provider.id === model.providerID),
      ).length,
  )
  const options = createMemo(() => [
    {
      value: "credit",
      title: credit() ?? "Credit",
      description: credit() ? undefined : "balance not read yet",
      footer: "Add credit",
      onSelect: () => void openUrl(RHO_BUY_PAGE).catch(() => showBuyPageUnreachable(toast)),
    },
    {
      value: "models",
      title: `${models()} ${models() === 1 ? "model" : "models"}`,
      description: "on RHOBEAR",
      footer: "Choose",
      onSelect: () => dialog.replace(() => <DialogModel integrationID="rhobear" />),
    },
    {
      value: "signout",
      title: "Sign out of this computer",
      footer: "Manage",
      onSelect: () =>
        dialog.replace(() => (
          <DialogIntegration
            integrationID="rhobear"
            onConnected={(integrationID) => openAfterSignIn(local, dialog, integrationID)}
          />
        )),
    },
  ])
  return <DialogSelect<string> title="RHOBEAR  signed in" options={options()} flat={true} renderFilter={false} />
}
