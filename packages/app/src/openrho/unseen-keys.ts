import { toaster } from "@openrho/ui/toast"
import { showToast } from "@/shell/notifications/toast"
import { keyRevoked } from "./key-changes"
import { keyName } from "./panel-model"
import type { useRhobear } from "./shared"
import type { T } from "./use-t"

export type Rhobear = ReturnType<typeof useRhobear>

// Keys whose secret nobody saw, by id, until a revoke of each goes through. They outlive the panel: one notice names
// them, and its Revoke again retries every one. Two keys may share a name, so the id is what keeps them apart. Each
// keeps the account that made it, which alone can revoke it or show it gone; `elsewhere` while another is signed in.
type UnseenKey = { readonly label: string; readonly account: string; readonly elsewhere: boolean }

const unseenKeys = new Map<string, UnseenKey>()

const revoking = new Set<string>()

let unseenNotice: number | undefined

// Whether the key is gone: its own account revoked it now, or that account's whole list no longer has it (a revoke
// whose answer was lost, or one made by hand since). Another account's answer, a signed-out or failed list, or a list
// that is not the whole account (a key core could not read) proves nothing.
async function revokeUnseen(rhobear: Rhobear, keyID: string, account: string) {
  const result = await rhobear.keys.revoke({ keyID, account }).catch(() => undefined)

  if (result?.revoked) return "gone"

  if (result?.otherAccount) return "elsewhere"
  const list = await rhobear.keys.list().catch(() => undefined)

  if (list && list.account !== account) return "elsewhere"

  return list?.complete && list.keys.every((key) => key.id !== keyID) ? "gone" : "kept"
}

export function discardUnseen(rhobear: Rhobear, t: T, keyID: string, key: Omit<UnseenKey, "elsewhere">) {
  unseenKeys.set(keyID, { ...key, elsewhere: false })

  if (revoking.has(keyID)) return
  revoking.add(keyID)
  void revokeUnseen(rhobear, keyID, key.account).then((outcome) => {
    revoking.delete(keyID)

    if (outcome === "gone") {
      unseenKeys.delete(keyID)
      keyRevoked()
    }

    if (outcome === "elsewhere") unseenKeys.set(keyID, { ...key, elsewhere: true })

    if (revoking.size === 0) showUnseen(rhobear, t)
  })
}

export function keyTitle(t: T, label: string) {
  const name = keyName(label)

  return name.key ? t(name.key) : name.text
}

function showUnseen(rhobear: Rhobear, t: T) {
  if (unseenNotice !== undefined) toaster.dismiss(unseenNotice)
  unseenNotice = undefined
  const keys = [...unseenKeys.values()]
  const labels = keys.map((key) => keyTitle(t, key.label))

  if (labels.length === 0) return
  unseenNotice = showToast({
    variant: "error",
    persistent: true,
    title:
      labels.length === 1
        ? t("openrho.keys.unseen.failed", { label: labels[0] })
        : t("openrho.keys.unseen.failedMany", { count: labels.length }),
    description: t(keys.some((key) => key.elsewhere) ? "openrho.keys.unseen.elsewhere" : "openrho.keys.unseen.detail"),
    actions: [
      {
        label: t("openrho.keys.unseen.retry"),
        onClick: () => [...unseenKeys].forEach(([id, key]) => discardUnseen(rhobear, t, id, key)),
      },
    ],
  })
}
