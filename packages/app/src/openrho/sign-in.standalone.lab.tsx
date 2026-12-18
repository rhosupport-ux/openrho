import { DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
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
