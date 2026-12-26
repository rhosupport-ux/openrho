import { For, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { gigabytes, money } from "@/servers/marketplace/catalog"
import { writeClipboardText } from "../clipboard"
import { Button, Line, List, Section, Tag, useCopied } from "../kit"
import { shortDate } from "../panel-model"
import { useT } from "../use-t"
import type { ShownServerWalk, WalkStep } from "./server-walk"

const STEP_TONE = { done: "green", current: "blue", todo: undefined } satisfies Record<
  WalkStep["state"],
  "green" | "blue" | undefined
>

/** Marketplace > Servers, above the shop: the order as it stands and what to do with the server it made. */
export function ServerWalkPanel(props: {
  walk: ShownServerWalk
  onClose: () => void
  onOpenHere: (key: string) => void
  onServers: () => void
}) {
  const t = useT()

  const language = useLanguage()

  const platform = usePlatform()

  const clip = useCopied((value) =>
    platform.writeClipboardText ? platform.writeClipboardText(value) : writeClipboardText(value),
  )

  const date = (value: string) => shortDate(value, language.intl())

  const body = () => {
    const walk = props.walk

    switch (walk.kind) {
      case "awaiting_payment":
        return (
          <div class="or-card">
            <h3>{t("openrho.servers.walk.unpaid")}</h3>
            <div class="or-row">
              <Button kind="primary" onClick={props.onServers}>
                {t("openrho.servers.walk.pay")}
              </Button>
            </div>
          </div>
        )
      case "setting_up":
        return (
          <div class="or-card">
            <h3>{t("openrho.servers.walk.settingUp")}</h3>
            <Show when={walk.steps.length}>
              <List>
                <For each={walk.steps}>
                  {(step) => (
                    <Line
                      title={step.label}
                      end={<Tag tone={STEP_TONE[step.state]}>{t("openrho.servers.walk.step." + step.state)}</Tag>}
                    />
                  )}
                </For>
              </List>
            </Show>
            <Show when={walk.note}>
              <p class="rb-note">{walk.note}</p>
            </Show>
          </div>
        )
      case "ready":
        return (
          <div class="or-card">
            <h3>{t("openrho.servers.walk.ready")}</h3>
            <p>{t("openrho.servers.walk.thisIsIt")}</p>
            <Show
              when={
                walk.name ||
                walk.sizeGb !== undefined ||
                walk.place ||
                walk.address ||
                walk.monthlyUsd !== undefined ||
                walk.nextBillAt
              }
            >
              <div>
                <Show when={walk.name}>
                  {(name) => (
                    <div class="rb-kv">
                      <span>{t("openrho.servers.walk.name")}</span>
                      <b>{name()}</b>
                    </div>
                  )}
                </Show>
                <Show when={walk.sizeGb !== undefined}>
                  <div class="rb-kv">
                    <span>{t("openrho.servers.walk.memory")}</span>
                    <b>{gigabytes(walk.sizeGb ?? 0)}</b>
                  </div>
                </Show>
                <Show when={walk.place}>
                  {(place) => (
                    <div class="rb-kv">
                      <span>{t("openrho.servers.walk.place")}</span>
                      <b>{place()}</b>
                    </div>
                  )}
                </Show>
                <Show when={walk.address}>
                  {(address) => (
                    <div class="rb-kv">
                      <span>{t("openrho.servers.walk.address")}</span>
                      <b class="rb-mono rb-ell">{address()}</b>
                      <Button small onClick={() => void clip.copy(address()).catch(() => undefined)}>
                        {clip.copied() === address()
                          ? t("openrho.servers.walk.copied")
                          : t("openrho.servers.walk.copy")}
                      </Button>
                    </div>
                  )}
                </Show>
                <Show when={walk.monthlyUsd !== undefined}>
                  <div class="rb-kv">
                    <span>{t("openrho.servers.walk.cost")}</span>
                    <b>{t("openrho.servers.walk.monthly", { price: money(walk.monthlyUsd ?? 0) })}</b>
                  </div>
                </Show>
                <Show when={walk.nextBillAt && date(walk.nextBillAt)}>
                  {(day) => (
                    <div class="rb-kv">
                      <span>{t("openrho.servers.walk.nextBill")}</span>
                      <b>{day()}</b>
                    </div>
                  )}
                </Show>
              </div>
            </Show>
            <Show when={walk.openHere}>
              {(key) => (
                <div class="or-row">
                  <Button kind="primary" onClick={() => props.onOpenHere(key())}>
                    {t("openrho.servers.walk.openHere")}
                  </Button>
                </div>
              )}
            </Show>
            <p>{t("openrho.servers.walk.phone")}</p>
            <p class="rb-note">{t("openrho.servers.walk.byItself")}</p>
          </div>
        )
      case "refunded":
      case "ended":
      case "stopped":
      case "failed":
      case "broken":
      case "ending": {
        const ends = walk.kind === "ending" && walk.endsAt ? date(walk.endsAt) : undefined

        return (
          <div class="or-card">
            <h3>
              {walk.kind === "ending"
                ? ends
                  ? t("openrho.servers.walk.ending", { date: ends })
                  : t("openrho.servers.walk.endingUnknown")
                : t("openrho.servers.walk." + walk.kind)}
            </h3>
            <p>{("note" in walk && walk.note) || t("openrho.servers.walk." + walk.kind + "Text")}</p>
            <div class="or-row">
              <Button onClick={props.onServers}>{t("openrho.servers.walk.see")}</Button>
            </div>
          </div>
        )
      }

      case "other":
        return <p class="rb-note">{walk.note}</p>
    }
  }

  return (
    <Section
      label={t("openrho.servers.walk.title")}
      more={
        <Button kind="plain" small onClick={props.onClose}>
          {t("openrho.moment.close")}
        </Button>
      }
    >
      {body()}
    </Section>
  )
}
