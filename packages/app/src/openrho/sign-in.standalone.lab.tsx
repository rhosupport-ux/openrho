import { DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import { RefusedNotice } from "./refused-notice"
import { OpenRhoSignIn } from "./sign-in"

export default {
  title: "App/OpenRho/Sign In",
  id: "app-openrho-sign-in",
}

/** A fresh install's new chat: Sign in with RHOBEAR opens its page alone; Use another provider opens the list. */
export const FreshInstall = {
  render: () => (
    <DialogLabRuntime integrations={[LAB_RHOBEAR]}>
      <OpenRhoSignIn directory={undefined} onDone={() => {}} />
    </DialogLabRuntime>
  ),
}

/** Over a new chat whose model's provider refuses: one with no credit, and one that works and so says nothing. */
export const Refused = {
  render: () => (
    <DialogLabRuntime integrations={[LAB_RHOBEAR]}>
      <RefusedNotice provider={{ id: "chutes", name: "Chutes" }} reason={() => "credit"} />
      <RefusedNotice provider={{ id: "google", name: "Google" }} reason={() => undefined} />
    </DialogLabRuntime>
  ),
}
