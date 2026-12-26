import { MarkdownProvider } from "@openrho/session-ui/context/markdown"
import { DialogLabRuntime, LAB_DIRECTORY, labPage, type LabAccount, type LabPages } from "@/lab/dialog-runtime"
import "./box/box.css"
import { MadeFiles } from "./chat-made"
import type { ServerConnection } from "@/runtime/server/registry"

/** The desktop app's own server: only there is a file this computer's to share. */
const OWN_COMPUTER: ServerConnection.Any = {
  type: "sidecar",
  variant: "base",
  displayName: "This computer",
  http: { url: "http://localhost:0" },
}

export default {
  title: "App/OpenRho/Share Made",
  id: "app-openrho-share-made",
}

/** A page an answer made, on the desktop app, with the account's shared pages as `lab` says. */
const story = (lab: LabPages, options: { account?: LabAccount; file?: string } = {}) => ({
  render: () => {
    Object.assign(window, { openrhoPages: lab })

    return (
      <DialogLabRuntime desktop servers={[OWN_COMPUTER]} account={options.account ?? "signed-in"}>
        <MarkdownProvider localFileExists={() => true} openLocalFile={() => {}}>
          <div style={{ padding: "24px", "max-width": "760px", margin: "auto" }}>
            <MadeFiles files={[options.file ?? "birthday-invitation.html"]} directory={LAB_DIRECTORY} />
          </div>
        </MarkdownProvider>
      </DialogLabRuntime>
    )
  },
})

export const NotShared = story({ pages: [] })
export const Shared = story({ pages: [labPage({ changed: false })] })
export const Changed = story({ pages: [labPage({ changed: true })] })
export const TakenDown = story({ pages: [labPage({ takenDown: true })] })
export const TakeBackFailed = story({ pages: [labPage()], keeps: true })
export const SignedOut = story({ pages: [] }, { account: "signed-out" })
export const NotAPage = story({ pages: [] }, { file: "bill.pdf" })
export const Outside = story({ pages: [] }, { file: "../birthday-invitation.html" })
export const OutsideAbsolute = story({ pages: [] }, { file: "/Users/alex/Documents/birthday-invitation.html" })
export const DotDot = story({ pages: [labPage()] }, { file: "sub/../birthday-invitation.html" })
export const Missing = story({ pages: [], missing: ["about.html", "data/prices.json"] })
export const Imports = story({ pages: [], reason: "imports" })
export const TooBig = story({ pages: [], reason: "413" })
export const TooMany = story({ pages: [], reason: "409" })
export const Refused = story({ pages: [], reason: "422" })
export const Pictures = story({ pages: [], reason: "pictures" })
export const Blocked = story({ pages: [], reason: "blocked" })
export const NoRoom = story({ pages: [], reason: "room" })
export const TooOften = story({ pages: [], reason: "slow" })
export const SharingOff = story({ pages: [], reason: "503" })
export const Offline = story({ pages: [], reason: "offline" })
