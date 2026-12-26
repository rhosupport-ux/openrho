import { createSignal, For, Show } from "solid-js"
import type { MemoryDisk } from "@openrho/schema/memory-disk"
import { useLanguage } from "../../runtime/i18n/language"
import { Button, Failed, Hero, Line, List, Loading, Section, Sheet, Toggle } from "../../openrho/kit"
import { Glyph } from "../../openrho/kit"
import { useT } from "../../openrho/use-t"
import { formatBytes, percent, PLACES, wentLine, type MemoryRow, type Worth } from "./memory-disk-model"
import files from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-folder.svg"
import shell from "../../../vendor/rhobear-design/parts/place-signs/rb-sign-running.svg"

export type PlaceReading = MemoryDisk.Place | "counting"

export type MemoryDiskViewProps = {
  readonly state: MemoryDisk.State | undefined
  readonly failed: boolean
  readonly places: Partial<Record<MemoryDisk.PlaceID, PlaceReading>>
  readonly copies: MemoryDisk.Copies | undefined
  readonly rows: readonly MemoryRow[]
  readonly worth: readonly Worth[]
  readonly onRetry: () => void
  readonly onToggle: (on: boolean) => void
  readonly onClear: (item: Worth) => void
  readonly onRun: () => void
  readonly onStop: (row: Extract<MemoryRow, { kind: "chat" }>) => void
}

/** The Memory and disk page: what this computer has, what holds it, and what is safe to clear. */
export function MemoryDiskView(props: MemoryDiskViewProps) {
  const t = useT()
  const language = useLanguage()
  const size = (bytes: number) => formatBytes(bytes)
  const used = (space: MemoryDisk.Space) => space.total - space.free

  // A downloaded model does not come back by itself, so it is asked about before it goes.
  const [confirming, setConfirming] = createSignal<Worth>()

  /** The button on a worth item: a copy is looked at, a model is asked about, the caches go. */
  const clear = (item: Worth) => {
    if (item.what === "copies") return props.onRun()
    if (item.what === "model") return setConfirming(item)
    props.onClear(item)
  }

  const meter = (part: number) => (
    <span class="rb-meter or-meter" aria-hidden="true">
      <i style={{ width: `${part}%` }} />
    </span>
  )

  const place = (id: MemoryDisk.PlaceID) => {
    const reading = props.places[id]
    if (reading === undefined || reading === "counting") return t("openrho.memoryDisk.place.counting")

    return `${size(reading.bytes)}${
      reading.unreadable ? ` · ${language.plural("openrho.memoryDisk.place.unreadable", reading.unreadable)}` : ""
    }`
  }

  const look = () => {
    const report = props.copies?.report
    if (!report) return t("openrho.memoryDisk.copies.never")

    return t("openrho.memoryDisk.copies.last", {
      when: new Date(report.at).toLocaleDateString(undefined, { day: "numeric", month: "long" }),
    })
  }

  const went = () => wentLine(props.copies?.report)

  return (
    <div class="settings-tab-body">
      <Show when={!props.failed} fallback={<Failed text={t("openrho.memoryDisk.failed")} onRetry={props.onRetry} />}>
        <Show when={props.state} fallback={<Loading rows={4} />}>
          {(state) => (
            <>
              <Section label={t("openrho.memoryDisk.memory")}>
                <List>
                  <Line
                    icon={<Glyph name="brain" />}
                    title={t("openrho.memoryDisk.memory.used", {
                      used: size(used(state().memory)),
                      total: size(state().memory.total),
                    })}
                    detail={t("openrho.memoryDisk.memory.free", { free: size(state().memory.free) })}
                    under={meter(percent(used(state().memory), state().memory.total))}
                  />
                </List>
              </Section>

              <Section label={t("openrho.memoryDisk.memory.what")}>
                <Show
                  when={props.rows.length}
                  fallback={
                    <Hero
                      icon={files}
                      title={t("openrho.memoryDisk.memory.empty")}
                      text={t("openrho.memoryDisk.memory.empty.text")}
                    />
                  }
                >
                  <List>
                    <For each={props.rows}>
                      {(row) => (
                        <Line
                          icon={
                            <Glyph name={row.kind === "model" ? "brain" : row.kind === "app" ? "laptop" : "chat"} />
                          }
                          title={
                            row.kind === "app"
                              ? t("openrho.memoryDisk.memory.app")
                              : row.kind === "model"
                                ? t("openrho.memoryDisk.memory.model", { name: row.name })
                                : row.title || t("openrho.memoryDisk.memory.chat")
                          }
                          detail={
                            row.kind === "chat"
                              ? [
                                  row.tools
                                    ? t("openrho.memoryDisk.memory.chat.detail.tools", { count: row.tools })
                                    : "",
                                  row.terminals
                                    ? t("openrho.memoryDisk.memory.chat.detail.terminals", { count: row.terminals })
                                    : "",
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || undefined
                              : undefined
                          }
                          end={
                            <>
                              <span class="rb-note or-num">
                                {row.bytes === undefined ? t("openrho.memoryDisk.memory.unknown") : size(row.bytes)}
                              </span>
                              <Show when={row.kind === "chat"}>
                                <Button small onClick={() => props.onStop(row as Extract<MemoryRow, { kind: "chat" }>)}>
                                  {t("openrho.memoryDisk.memory.stop")}
                                </Button>
                              </Show>
                            </>
                          }
                        />
                      )}
                    </For>
                  </List>
                </Show>
              </Section>

              <Section label={t("openrho.memoryDisk.disk")}>
                <List>
                  <Show
                    when={state().disk.total > 0}
                    fallback={<Line icon={<Glyph name="folder" />} title={t("openrho.memoryDisk.disk.unread")} />}
                  >
                    <Line
                      icon={<Glyph name="folder" />}
                      title={t("openrho.memoryDisk.disk.used", {
                        used: size(used(state().disk)),
                        total: size(state().disk.total),
                      })}
                      detail={t("openrho.memoryDisk.disk.free", { free: size(state().disk.free) })}
                      under={meter(percent(used(state().disk), state().disk.total))}
                    />
                  </Show>
                </List>
              </Section>

              <Section label={t("openrho.memoryDisk.places")}>
                <List>
                  <For each={PLACES}>
                    {(id) => (
                      <Line
                        icon={<Glyph name="folder" />}
                        title={t(`openrho.memoryDisk.place.${id}`)}
                        end={<span class="rb-note or-num">{place(id)}</span>}
                      />
                    )}
                  </For>
                </List>
              </Section>

              <Section label={t("openrho.memoryDisk.worth")}>
                <Show
                  when={props.worth.length}
                  fallback={
                    <Hero
                      icon={shell}
                      title={t("openrho.memoryDisk.worth.none")}
                      text={t("openrho.memoryDisk.worth.none.text")}
                    />
                  }
                >
                  <List>
                    <For each={props.worth}>
                      {(item) => (
                        <Line
                          icon={<Glyph name={item.what === "model" ? "brain" : "trash"} />}
                          title={
                            item.what === "caches"
                              ? t("openrho.memoryDisk.worth.caches")
                              : item.what === "model"
                                ? (item.name ?? item.id)
                                : t("openrho.memoryDisk.place.copies")
                          }
                          detail={
                            item.what === "caches"
                              ? t("openrho.memoryDisk.worth.caches.why")
                              : item.what === "model"
                                ? t("openrho.memoryDisk.worth.model.why")
                                : t("openrho.memoryDisk.worth.copies.why")
                          }
                          end={
                            <>
                              <span class="rb-note or-num">{size(item.bytes)}</span>
                              <Button small onClick={() => clear(item)}>
                                {item.what === "copies"
                                  ? t("openrho.memoryDisk.worth.copies.clear")
                                  : t("openrho.memoryDisk.worth.caches.clear")}
                              </Button>
                            </>
                          }
                        />
                      )}
                    </For>
                  </List>
                </Show>
              </Section>

              <Section label={t("openrho.memoryDisk.copies.title")}>
                <List>
                  <Line
                    icon={<Glyph name="branch" />}
                    title={t("openrho.memoryDisk.copies.switch")}
                    detail={t("openrho.memoryDisk.copies.text")}
                    end={
                      <Toggle
                        on={props.copies?.enabled === true}
                        label={t("openrho.memoryDisk.copies.switch")}
                        onChange={props.onToggle}
                      />
                    }
                  />
                  <Show when={props.copies?.enabled}>
                    <Line
                      title={look()}
                      detail={
                        went().count
                          ? language.plural("openrho.memoryDisk.copies.went", went().count, {
                              size: size(went().bytes),
                            })
                          : t("openrho.memoryDisk.copies.went.none")
                      }
                      end={
                        <Button small onClick={props.onRun}>
                          {t("openrho.memoryDisk.worth.copies.clear")}
                        </Button>
                      }
                    />
                    <For each={props.copies?.report?.stayed ?? []}>
                      {(copy) => (
                        <Line
                          title={copy.name}
                          detail={
                            copy.reason === "notOnRemote" && copy.count
                              ? t("openrho.memoryDisk.copies.why.commits", { count: copy.count })
                              : t(`openrho.memoryDisk.copies.why.${copy.reason}`)
                          }
                          end={<span class="rb-note">{t("openrho.memoryDisk.copies.stayed")}</span>}
                        />
                      )}
                    </For>
                  </Show>
                </List>
              </Section>
            </>
          )}
        </Show>
      </Show>
      <Show when={confirming()}>
        {(item) => (
          <ClearModelSheet
            name={item().name ?? item().id}
            size={formatBytes(item().bytes)}
            onCancel={() => setConfirming(undefined)}
            onClear={() => {
              // Read it before the question closes: afterwards Solid refuses, and nothing would be removed.
              const model = item()
              setConfirming(undefined)
              props.onClear(model)
            }}
          />
        )}
      </Show>
    </div>
  )
}

/** The question before a downloaded model goes: it does not come back by itself. */
export function ClearModelSheet(props: {
  readonly name: string
  readonly size: string
  readonly onCancel: () => void
  readonly onClear: () => void
}) {
  const t = useT()

  return (
    <Sheet title={t("openrho.memoryDisk.worth.model.title")} onClose={props.onCancel}>
      <p>{t("openrho.memoryDisk.worth.model.text", { name: props.name, size: props.size })}</p>
      <p>{t("openrho.memoryDisk.worth.model.gone")}</p>
      <div class="or-row">
        <Button onClick={props.onCancel}>{t("common.cancel")}</Button>
        <Button kind="danger" onClick={props.onClear}>
          {t("openrho.memoryDisk.worth.model.clear")}
        </Button>
      </div>
    </Sheet>
  )
}

/** The question before a chat's work stops: what it costs, and where it stays. */
export function StopSheet(props: { title: string | undefined; onCancel: () => void; onStop: () => void }) {
  const t = useT()

  return (
    <Sheet title={t("openrho.memoryDisk.memory.stop.title")} onClose={props.onCancel}>
      <p>{props.title}</p>
      <p>{t("openrho.memoryDisk.memory.stop.text")}</p>
      <div class="or-row">
        <Button onClick={props.onCancel}>{t("common.cancel")}</Button>
        <Button kind="danger" onClick={props.onStop}>
          {t("openrho.memoryDisk.memory.stop")}
        </Button>
      </div>
    </Sheet>
  )
}
