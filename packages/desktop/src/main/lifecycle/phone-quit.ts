import { dialog, type BrowserWindow } from "electron"
import { nativeT } from "../native/translations"
import { getReadyForPhone } from "../service/phone"
import { initialState, transition, type Event } from "./phone-quit-machine"

/** Tells someone who keeps OpenRho ready for their phone what quitting does to it. */
export function createPhoneQuit(input: {
  readonly parent: () => BrowserWindow | undefined
  readonly quit: () => void
  readonly closeWindows: () => void
}) {
  const current = { state: initialState, open: new AbortController() }

  const dispatch = (event: Event) => {
    const next = transition(current.state, event)
    current.state = next.state

    next.commands.forEach((command) => {
      if (command.type === "ask") return ask()

      if (command.type === "quit") return input.quit()

      if (command.type === "close-windows") return input.closeWindows()

      current.open.abort()
    })

    return next.holdsQuit
  }

  const ask = () => {
    current.open = new AbortController()
    const parent = input.parent()

    const options: Electron.MessageBoxOptions = {
      type: "info",
      message: nativeT("desktop.phoneQuit.message"),
      detail: nativeT("desktop.phoneQuit.detail"),
      buttons: [nativeT("desktop.phoneQuit.quit"), nativeT("desktop.phoneQuit.keep")],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      signal: current.open.signal,
    }

    // A failed dialog must not leave the quit held forever.
    void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options))
      .then((result) => (result.response === 0 ? ("quit" as const) : ("keep" as const)))
      .catch(() => "quit" as const)
      .then((choice) => dispatch({ type: "answered", choice }))
  }

  return {
    holdsQuit: () => dispatch({ type: "quit.requested", ready: getReadyForPhone() === true }),
    startedAgain: () => void dispatch({ type: "app.started-again" }),
  }
}
