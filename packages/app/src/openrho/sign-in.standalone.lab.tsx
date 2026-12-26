import { DialogLabRuntime, LAB_RHOBEAR } from "@/lab/dialog-runtime"
import { NoModelNotice } from "./no-model-notice"
import { AllRefusedNotice, RefusedNotice } from "./refused-notice"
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

/** Every key on this computer rejected, before anything is sent. */
export const AllRefused = {
  render: () => (
    <DialogLabRuntime integrations={[LAB_RHOBEAR]}>
      <AllRefusedNotice
        refused={[
          { id: "chutes", name: "Chutes", reason: "key" },
          { id: "deepinfra", name: "Deep Infra", reason: "key" },
        ]}
        held={false}
      />
    </DialogLabRuntime>
  ),
}

const signedIn = {
  ...LAB_RHOBEAR,
  connections: [{ type: "credential" as const, method: "oauth" as const, id: "cred_lab", label: "Default" }],
}

/** A message sent with no model, by a person who is signed in and by one who is not. */
export const NoModel = {
  args: { signedIn: true },
  render: (args: { signedIn: boolean; modelsRead?: "failed" | "slow" }) => (
    <DialogLabRuntime integrations={[args.signedIn ? signedIn : LAB_RHOBEAR]} modelsRead={args.modelsRead ?? "slow"}>
      <NoModelNotice directory={undefined} />
    </DialogLabRuntime>
  ),
}

export const NoModelSignedOut = { ...NoModel, args: { signedIn: false } }

/** The same signed-in person, whose models the server could not read. */
export const NoModelFailed = { ...NoModel, args: { signedIn: true, modelsRead: "failed" as const } }
