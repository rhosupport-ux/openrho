import { powerSaveBlocker } from "electron"
import { selectKeepAwakeBlocker } from "../../shared/ipc-contract"
import { KEEP_AWAKE_KEY } from "../storage/keys"
import { getStore } from "../storage/store"

/** Whether the setting keeps the computer awake while work goes on. On until the person turns it off. */
export function getKeepComputerAwake() {
  return getStore().get(KEEP_AWAKE_KEY) !== false
}

/** The windows with work in progress, by webContents id. */
const working = new Set<number>()

let blocker: number | undefined

function apply() {
  const kind = selectKeepAwakeBlocker({ enabled: getKeepComputerAwake(), working: working.size > 0 })

  if (kind === undefined) {
    if (blocker !== undefined && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker)
    blocker = undefined

    return
  }

  // The OS can drop a blocker, so whether it still runs is asked each time.
  if (blocker === undefined || !powerSaveBlocker.isStarted(blocker)) blocker = powerSaveBlocker.start(kind)
}

/** Records whether a window has a chat or an automation working, and holds or releases the computer. */
export function setWindowWorking(id: number, value: boolean) {
  if (value) working.add(id)
  else working.delete(id)
  apply()
}

/** A window that closed has no work going on. */
export function forgetWindowWorking(id: number) {
  working.delete(id)
  apply()
}

/** Saves the setting and applies it at once, so turning it off lets the computer sleep now. */
export function setKeepComputerAwake(enabled: boolean) {
  getStore().set(KEEP_AWAKE_KEY, enabled)
  apply()
}
