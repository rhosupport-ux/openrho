import { createResource, createSignal, Match, Show, Switch } from "solid-js"
import { usePlugin } from "@openrho/plugin/gui"
import { Button } from "@openrho/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { Loader } from "@openrho/ui/loader"
import { Select } from "@openrho/ui/select"
import { showToast } from "@openrho/ui/toast"
import type ModelEditor from "./index"
import type { Printable } from "./printable"
import { forPrinter } from "./project"

/** Picked instead of a printer: it is chosen in the slicer. The list shows nothing for an empty value. */
const there = "-"

/** Opens the model in the person's own slicer, with the printer they pick. The print itself is started there. */
export default function Print(props: { model: Printable; close(): void }) {
  const ctx = usePlugin<typeof ModelEditor>()
  const last = ctx.stores.print
  const [found] = createResource(async () => (await ctx.desktop?.slicers().catch(() => [])) ?? [])
  const [picked, setPicked] = createSignal<{ readonly slicer?: string; readonly printer?: string }>({})
  const [busy, setBusy] = createSignal(false)

  const slicer = () => {
    const wanted = picked().slicer ?? last.value?.slicer

    return found()?.find((item) => item.name === wanted) ?? found()?.[0]
  }

  // A file with settings or plates of its own goes over untouched: those are worth more than our choice of printer.
  const printers = () => (props.model.project ? [] : (slicer()?.printers ?? []))

  // Never a guess: without a printer the person picked before or uses in the slicer now, the slicer keeps its own.
  const printer = () => {
    const named = (name: string | undefined) => printers().find((item) => item.name === name)
    const said = picked().printer ?? last.value?.printers[slicer()?.name ?? ""]

    return said === there ? undefined : (named(said) ?? named(slicer()?.chosen))
  }

  /** The model for this slicer. A shape without a printer goes as it is: every slicer reads it. */
  const made = async () => {
    const chosen = printer()

    if (!chosen) return props.model.file()
    const file = await props.model.colored()
    const ready = await forPrinter(file.bytes, chosen)

    if (ready) return { name: file.name, bytes: ready }
    showToast({ title: ctx.t("print.colors", { slicer: slicer()!.name }) })

    return file
  }

  const run = async (work: () => Promise<boolean>, problem: string) => {
    if (busy()) return
    setBusy(true)

    try {
      if (await work()) props.close()
    } catch {
      showToast({ variant: "error", title: problem })
    } finally {
      setBusy(false)
    }
  }

  const open = () => {
    const chosen = slicer()

    if (!chosen) return
    void run(
      async () => {
        const used = printer()?.name ?? there

        await ctx.desktop?.slice(await made(), chosen.name)
        last.update((draft) => {
          draft.slicer = chosen.name

          if (printers().length) draft.printers[chosen.name] = used
        })

        return true
      },
      ctx.t("print.failed", { slicer: chosen.name }),
    )
  }

  const save = () =>
    void run(async () => {
      const file = await props.model.file()

      return ctx.system.save({ name: file.name, content: file.bytes.slice() })
    }, ctx.t("print.notSaved"))

  return (
    <Dialog fit size="normal">
      <DialogHeader>
        <DialogTitleGroup title={ctx.t("print.title", { name: props.model.name })} />
      </DialogHeader>
      <DialogBody class="flex flex-col gap-4 px-4 py-1 text-13-regular text-v2-text-text-muted">
        <Switch fallback={<Loader />}>
          <Match when={slicer()}>
            {(slicer) => (
              <>
                <p>{ctx.t("print.about")}</p>
                <label class="flex items-center justify-between gap-4">
                  <span>{ctx.t("print.with")}</span>
                  <Select
                    appearance="base"
                    aria-label={ctx.t("print.with")}
                    options={[...(found() ?? [])]}
                    current={slicer()}
                    value={(item) => item.name}
                    label={(item) => item.name}
                    disabled={busy()}
                    placement="bottom-end"
                    class="!w-fit max-w-full"
                    onSelect={(item) => item && setPicked({ slicer: item.name })}
                  />
                </label>
                <Show
                  when={printers().length}
                  fallback={
                    <p>{ctx.t(props.model.project ? "print.project" : "print.choose", { slicer: slicer().name })}</p>
                  }
                >
                  <label class="flex items-center justify-between gap-4">
                    <span>{ctx.t("print.printer")}</span>
                    <Select
                      appearance="base"
                      aria-label={ctx.t("print.printer")}
                      options={[...printers().map((item) => item.name), there]}
                      current={printer()?.name ?? there}
                      label={(name) => (name === there ? ctx.t("print.there", { slicer: slicer().name }) : name)}
                      disabled={busy()}
                      placement="bottom-end"
                      class="!w-fit max-w-full"
                      onSelect={(name) => name !== null && setPicked({ slicer: slicer().name, printer: name })}
                    />
                  </label>
                </Show>
              </>
            )}
          </Match>
          <Match when={found()}>
            <p>{ctx.t(ctx.desktop ? "print.none" : "print.browser")}</p>
          </Match>
        </Switch>
      </DialogBody>
      <DialogFooter>
        <Button size="large" variant={slicer() ? "ghost" : "submit"} disabled={busy() || found.loading} onClick={save}>
          {ctx.t("print.save")}
        </Button>
        <Show when={slicer()}>
          {(slicer) => (
            <Button size="large" variant="submit" disabled={busy()} onClick={open}>
              {ctx.t("print.open", { slicer: slicer().name })}
            </Button>
          )}
        </Show>
      </DialogFooter>
    </Dialog>
  )
}
