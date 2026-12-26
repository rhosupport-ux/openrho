import { createResource, createSignal, For, Show } from "solid-js"
import { onAccountChange } from "../account"
import { Button, Failed, Glyph, Line, List, Section } from "../kit"
import { useCopy, useRhobear } from "../shared"
import { useT } from "../use-t"

/**
 * Every page the account shared, from any chat and any computer: a link that still opens can always be taken back here,
 * also when its chat has moved on or its file is gone. Nothing shared, nothing shown.
 */
export function SharedPages() {
  const t = useT()
  const rhobear = useRhobear()
  const clipboard = useCopy()
  const [list, actions] = createResource(() => rhobear.pages.list())
  const [confirm, setConfirm] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const again = () => void actions.refetch()
  onAccountChange(again)
  // A resource throws its error when read.
  const pages = () => (list.error ? [] : (list.latest?.pages ?? []))

  const takeBack = async (pageID: string) => {
    if (busy()) return
    setBusy(true)
    setFailed(false)
    const answer = await rhobear.pages.takeBack({ pageID }).catch(() => undefined)
    setFailed(!answer?.taken)
    setConfirm(undefined)
    setBusy(false)
    again()
  }

  return (
    <Show when={list.error || pages().length || failed()}>
      <Section label={t("openrho.pages.title")}>
        <Show when={list.error}>
          <Failed text={t("openrho.made.share.listFailed")} onRetry={again} />
        </Show>
        <List>
          <For each={pages()}>
            {(page) => (
              <Line
                icon={<Glyph name="out" />}
                title={page.title || t("openrho.pages.untitled")}
                detail={
                  page.takenDown
                    ? t("openrho.made.share.takenDown")
                    : confirm() === page.id
                      ? t("openrho.pages.confirm")
                      : page.url.replace(/^https:\/\//, "")
                }
                bad={confirm() === page.id}
                end={
                  <Show when={!page.takenDown}>
                    <Show
                      when={confirm() === page.id}
                      fallback={
                        <>
                          <Button small onClick={() => void clipboard.copy(page.url)}>
                            {t("openrho.made.share.copy")}
                          </Button>
                          <Button small disabled={busy()} onClick={() => setConfirm(page.id)}>
                            {t("openrho.made.share.takeBack")}
                          </Button>
                        </>
                      }
                    >
                      <Button small kind="danger" busy={busy()} onClick={() => void takeBack(page.id)}>
                        {t("openrho.made.share.takeBack")}
                      </Button>
                      <Button small disabled={busy()} onClick={() => setConfirm(undefined)}>
                        {t("openrho.keys.cancel")}
                      </Button>
                    </Show>
                  </Show>
                }
              />
            )}
          </For>
        </List>
        <Show when={failed()}>
          <p class="or-lead or-bad" role="alert">
            {t("openrho.made.share.notTaken")}
          </p>
        </Show>
        <Show when={clipboard.message()}>
          <p class="or-lead" role="status">
            {clipboard.message()}
          </p>
        </Show>
      </Section>
    </Show>
  )
}
