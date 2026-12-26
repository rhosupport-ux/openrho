import { Button } from "@openrho/ui/button"
import { Checkbox } from "@openrho/ui/checkbox"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { createSignal, For, onCleanup, Show, type Accessor } from "solid-js"
import { createKeyed, usePlugin, type DialogHandle } from "@openrho/plugin/gui"
import { OLDER, removeDevice, timeText, type DevicesClient, type PairedDevices } from "./devices"
import type definition from "./index"

/** Where phones that signed in with the RHOBEAR account, rather than by pairing, are signed out. */
const ACCOUNT_DEVICES_URL = "https://api.rhobear.ai/account#devices"

/** The open "Remove" dialog. */
type OpenedDialog = { dialog?: DialogHandle }

/** Another device pairs, or is last used, while the page is open. */
const REFRESH_MS = 5_000

export function PairedDevicesSection(props: {
  client: Accessor<DevicesClient | undefined>
  /** Gives the server a new password; undefined while the app cannot. */
  resetPassword: Accessor<(() => Promise<void>) | undefined>
}) {
  const ctx = usePlugin<typeof definition>()
  const ui = ctx.ui
  const [list, setList] = createSignal<PairedDevices>()
  const [failed, setFailed] = createSignal(false)
  const [now, setNow] = createSignal(Date.now())
  const latest = { read: 0 }

  const refresh = async () => {
    const client = props.client()
    latest.read += 1
    const read = latest.read

    if (!client) return setList(undefined)

    // Only the last read counts: an earlier answer could still show a device that was removed since.
    const answer = await client.paired({ signal: ctx.signal }).catch(() => undefined)

    if (read !== latest.read || ctx.signal.aborted) return
    setNow(Date.now())
    setFailed(answer === undefined)

    if (answer) setList(answer)
  }

  createKeyed(
    () => props.client(),
    () => void refresh(),
  )

  const timer = setInterval(() => document.hidden || void refresh(), REFRESH_MS)
  onCleanup(() => {
    clearInterval(timer)
    latest.read += 1
  })

  const used = (time: number | undefined) =>
    time === undefined
      ? ctx.t("devices.unused")
      : ctx.t("devices.used", { time: timeText(time, now(), ctx.locale.locale()) })

  const ask = (device: { readonly id: string; readonly name?: string }) => {
    const opened: OpenedDialog = {}

    opened.dialog = ctx.dialogs.open(() => (
      <RemoveDialog
        name={device.name}
        canResetPassword={props.resetPassword() !== undefined}
        remove={async (withPassword) => {
          const client = props.client()
          const password = withPassword ? props.resetPassword() : undefined

          if (!client || (withPassword && !password)) throw new Error("The local server is not running")
          await removeDevice({ client, deviceID: device.id, password, signal: ctx.signal }).finally(() => refresh())
        }}
        close={() => opened.dialog?.close()}
      />
    ))
  }

  const empty = () => {
    const current = list()

    return current !== undefined && current.devices.length === 0 && current.older === undefined
  }

  return (
    <ui.SettingsSection
      title={ctx.t("devices.title")}
      footer={
        <Show when={failed()}>
          <p class="text-text-danger-base" role="alert">
            {ctx.t("devices.error")}
          </p>
        </Show>
      }
    >
      <Show when={empty()}>
        <ui.SettingsRow title={ctx.t("devices.empty")} description={ctx.t("devices.empty.description")} />
      </Show>
      <For each={list()?.devices}>
        {(device) => (
          <ui.SettingsRow
            title={device.name}
            description={`${ctx.t("devices.paired", { time: timeText(device.time.paired, now(), ctx.locale.locale()) })} · ${used(device.time.used)}`}
          >
            <Button
              variant="neutral"
              aria-label={ctx.t("devices.remove.label", { name: device.name })}
              onClick={() => ask(device)}
            >
              {ctx.t("devices.remove")}
            </Button>
          </ui.SettingsRow>
        )}
      </For>
      <Show when={list()?.older}>
        {(older) => (
          <ui.SettingsRow
            title={ctx.t("devices.older")}
            description={`${ctx.t("devices.older.description")} ${used(older().used)}`}
          >
            <ui.Button onClick={() => ask({ id: OLDER })}>{ctx.t("devices.older.remove")}</ui.Button>
          </ui.SettingsRow>
        )}
      </Show>
      <ui.SettingsRow title={ctx.t("account.title")} description={ctx.t("account.description")}>
        <ui.Button onClick={() => void ctx.system.openExternal(ACCOUNT_DEVICES_URL)}>{ctx.t("account.open")}</ui.Button>
      </ui.SettingsRow>
    </ui.SettingsSection>
  )
}

function RemoveDialog(props: {
  /** Absent for the older phones together. */
  name: string | undefined
  canResetPassword: boolean
  remove: (withPassword: boolean) => Promise<void>
  close: () => void
}) {
  const ctx = usePlugin<typeof definition>()
  const [password, setPassword] = createSignal(false)
  const [state, setState] = createSignal<"ready" | "removing" | "failed">("ready")

  // Escape closes any dialog, but what was asked for goes on: a failure is then said outside it.
  let closed = false
  onCleanup(() => (closed = true))

  const remove = () => {
    setState("removing")
    void props.remove(password()).then(props.close, () => {
      if (!closed) return setState("failed")

      if (ctx.signal.aborted) return
      ctx.toast.show({
        variant: "error",
        title: ctx.t("remove.error.late", { name: props.name ?? ctx.t("devices.older") }),
      })
    })
  }

  return (
    <Dialog fit preventBackdropDismiss={state() === "removing"}>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={props.name === undefined ? ctx.t("remove.older.title") : ctx.t("remove.title", { name: props.name })}
          description={ctx.t(props.name === undefined ? "remove.older.description" : "remove.description")}
        />
      </DialogHeader>
      <DialogBody class="flex flex-col gap-3 px-4 pb-4">
        <Show when={props.canResetPassword}>
          <Checkbox checked={password()} disabled={state() === "removing"} onChange={setPassword}>
            {ctx.t("remove.password")}
          </Checkbox>
          <p class="text-12-regular leading-[var(--line-height-compact)] text-v2-text-text-muted">
            {ctx.t("remove.password.description")}
          </p>
        </Show>
        <Show when={state() === "failed"}>
          <p class="text-12-regular leading-[var(--line-height-compact)] text-text-danger-base" role="alert">
            {ctx.t("remove.error")}
          </p>
        </Show>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={state() === "removing"} onClick={props.close}>
          {ctx.t("common.cancel")}
        </Button>
        <Button variant="danger" disabled={state() === "removing"} onClick={remove}>
          {ctx.t(state() === "removing" ? "remove.running" : password() ? "remove.confirm.password" : "devices.remove")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
