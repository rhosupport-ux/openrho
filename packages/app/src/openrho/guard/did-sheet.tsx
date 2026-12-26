import type { SessionMessageInfo } from "@openrho/client/promise"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { Portal } from "solid-js/web"
import { useLanguage } from "@/runtime/i18n/language"
import { getRelativeTime } from "@/shell/time"
import { Button, Glyph, Line, List, Sheet } from "../kit"
import { useT } from "../use-t"
import { pageOf, pagesOf, whatItDid, type Did } from "./did"
import type { GlyphName } from "../glyphs"
import "./guard.css"

const [asked, setAsked] = createSignal(0)

/** Opens "What it did" for the chat on screen: its line in the chat's own menu, and its command. */
export const openDid = () => void setAsked((value) => value + 1)

const ICON: Record<Did["kind"], GlyphName> = {
  command: "play",
  file: "edit",
  send: "out",
  tool: "gear",
  web: "search",
}

const FILE_ICON: Record<NonNullable<Did["change"]>, GlyphName> = {
  made: "plus",
  changed: "edit",
  deleted: "trash",
}

const EMPTY: Did[] = []

/**
 * What the chat did, in plain words and newest first, read from the calls the chat already holds. A line opens the call
 * it came from in the chat. A chat with thousands of calls shows a page of them at once.
 */
export function WhatItDid(props: {
  messages: () => readonly SessionMessageInfo[]
  /** The chat's older messages, which are only read when somebody scrolls there. */
  older: { more: () => boolean; load: (signal: AbortSignal) => Promise<unknown> }
  /** Scrolls the chat to the call a line came from. */
  reveal: (messageID: string) => void
}) {
  const t = useT()
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)
  const [page, setPage] = createSignal(0)
  const [reading, setReading] = createSignal<"done" | "reading" | "failed">("done")

  createEffect(
    on(
      asked,
      () => {
        setPage(0)
        setOpen(true)
      },
      { defer: true },
    ),
  )

  // The list says "every", so the rest of a long chat is read once it opens, and again when the transcript says
  // there is older history after all.
  createEffect(
    on([open, () => props.older.more()], ([isOpen]) => {
      if (!isOpen) return
      const stop = new AbortController()

      onCleanup(() => stop.abort())

      const read = async () => {
        while (!stop.signal.aborted && props.older.more()) {
          setReading("reading")
          await props.older.load(stop.signal)
        }

        if (!stop.signal.aborted) setReading("done")
      }

      void read().catch(() => {
        if (!stop.signal.aborted) setReading("failed")
      })
    }),
  )

  // Nothing is read while the list is closed: a chat of five thousand calls costs nothing until it is opened.
  const done = createMemo(() => (open() ? whatItDid(props.messages()) : EMPTY))
  // A page that the list no longer has (a message arrived while it was open) falls back to the last one.
  const here = createMemo(() => Math.min(page(), pagesOf(done()) - 1))
  const shown = createMemo(() => pageOf(done(), here()))
  const pages = createMemo(() => pagesOf(done()))

  const word = (item: Did) => {
    if (item.kind === "file" && item.change) return t(`openrho.guard.did.${item.change}`, { name: item.name })
    if (item.kind === "command")
      return item.steps
        ? t.count("openrho.guard.did.script", item.steps)
        : item.script
          ? t("openrho.guard.did.script.plain")
          : t("openrho.guard.did.command", { name: item.name })

    return t(`openrho.guard.did.${item.kind}`, { name: item.name })
  }

  const revealLine = (item: Did) => {
    setOpen(false)
    props.reveal(item.messageID)
  }

  return (
    <Show when={open()}>
      <Portal>
        <div class="rb-app or-guard-over">
          <Sheet wide label={t("openrho.guard.did")} onClose={() => setOpen(false)}>
            <h2>{t("openrho.guard.did")}</h2>
            <p class="or-guard-note">{t("openrho.guard.did.text")}</p>
            <Show when={reading() !== "done"}>
              <p class="or-guard-note" role="status">
                {t(reading() === "failed" ? "openrho.guard.did.part" : "openrho.guard.did.reading")}
              </p>
            </Show>
            <Show
              when={shown().length}
              fallback={
                <Show when={reading() === "done"}>
                  <p class="or-guard-note">{t("openrho.guard.did.none")}</p>
                </Show>
              }
            >
              <List>
                <For each={shown()}>
                  {(item) => (
                    <Line
                      icon={
                        <Glyph name={item.kind === "file" && item.change ? FILE_ICON[item.change] : ICON[item.kind]} />
                      }
                      title={word(item)}
                      bad={item.failed}
                      detail={
                        item.failed
                          ? t("openrho.guard.did.failed")
                          : getRelativeTime(new Date(item.at).toISOString(), language.t, language.intl())
                      }
                      onOpen={() => revealLine(item)}
                    />
                  )}
                </For>
              </List>
            </Show>
            <Show when={pages() > 1}>
              <div class="or-row">
                <Button small disabled={here() === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>
                  {t("openrho.guard.did.newer")}
                </Button>
                <span class="or-guard-note">{t("openrho.guard.did.page", { page: here() + 1, pages: pages() })}</span>
                <Button
                  small
                  disabled={page() >= pages() - 1}
                  onClick={() => setPage((value) => Math.min(pages() - 1, value + 1))}
                >
                  {t("openrho.guard.did.older")}
                </Button>
              </div>
            </Show>
            <Button kind="plain" onClick={() => setOpen(false)}>
              {t("openrho.guard.did.close")}
            </Button>
          </Sheet>
        </div>
      </Portal>
    </Show>
  )
}
