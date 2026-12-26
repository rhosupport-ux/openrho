import type { GuardState } from "@openrho/client/promise"
import { createResource } from "solid-js"
import { useNewDesigns } from "../config"
import { useClient } from "../context/client"
import { useDialog } from "../ui/dialog"
import { DialogSelect } from "../ui/dialog-select"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"

type Mode = GuardState["now"]["mode"]

const MODES: ReadonlyArray<{ value: Mode; title: string; description: string }> = [
  { value: "ask", title: "Ask me first", description: "before every change" },
  { value: "big", title: "Ask before big changes", description: "deleting a lot, sending, spending, servers" },
  { value: "go", title: "Full access", description: "works without asking: it can delete, send and spend" },
]

/** How freely the agent works: in this chat, or in every chat when none is open. */
export function DialogGuard(props: { sessionID?: string }) {
  const client = useClient()
  const dialog = useDialog()
  const toast = useToast()
  const newDesigns = useNewDesigns()
  const [state] = createResource(() =>
    (props.sessionID
      ? client.api.guard.chat({ sessionID: props.sessionID })
      : client.api.guard.get().then((all) => all.state)
    ).catch(() => undefined),
  )

  const choose = (mode: Mode) => {
    dialog.clear()
    void (
      props.sessionID
        ? client.api.guard.chooseChat({ sessionID: props.sessionID, choice: { mode } })
        : client.api.guard.choose({ mode })
    ).then(
      () =>
        toast.show({
          message: `${MODES.find((item) => item.value === mode)!.title}: ${props.sessionID ? "in this chat" : "in every chat"}`,
          variant: mode === "go" ? "warning" : "info",
        }),
      (error) => toast.show({ message: errorMessage(error), variant: "error" }),
    )
  }

  return (
    <DialogSelect<Mode>
      title={props.sessionID ? "What may it do in this chat?" : "What may it do?"}
      renderFilter={!newDesigns()}
      flat={true}
      current={state()?.now.mode}
      options={MODES.map((item) => ({ ...item, onSelect: () => choose(item.value) }))}
    />
  )
}

type Folder = Awaited<ReturnType<ReturnType<typeof useClient>["api"]["guard"]["folders"]>>[number]

/** A folder whose own settings would start something: asked once for exactly that, and nothing of it runs before. */
export function DialogGuardFolder(props: { folder: Folder }) {
  const client = useClient()
  const dialog = useDialog()
  const toast = useToast()
  const say = (yes: boolean) => {
    dialog.clear()
    void client.api.guard
      .folder({ folder: props.folder.folder, mark: props.folder.mark, yes })
      .catch((error) => toast.show({ message: errorMessage(error), variant: "error" }))
  }

  return (
    <DialogSelect<string>
      title="This folder wants to start things by itself"
      asks
      footerHints={[{ title: "next answer", label: "tab" }]}
      // No filter: typing "yes" would leave only the yes to press Enter on.
      renderFilter={false}
      flat={true}
      facts={{
        title:
          props.folder.items.length === 1 ? "It would start" : `It would start ${props.folder.items.length} things`,
        // The folder wrote these: blank lines or a run of spaces must not push a command out of sight.
        lines: props.folder.items.map((item) =>
          `• ${item.name}: ${item.text === item.name ? item.kind : item.text}`.replace(/\s+/g, " "),
        ),
      }}
      options={[
        { value: "no", title: "No", description: "the chat works without it", onSelect: () => say(false) },
        {
          value: "later",
          title: "Decide later",
          description: "nothing starts until then",
          onSelect: () => dialog.clear(),
        },
        {
          value: "yes",
          title: "Yes, for this folder",
          description: "only if you know who made it",
          onSelect: () => say(true),
        },
      ]}
    />
  )
}
