import { Button } from "@openrho/ui/button"
import { Checkbox } from "@openrho/ui/checkbox"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@openrho/ui/dialog"
import { useDialog, useDialogLayer } from "@openrho/ui/context/dialog"
import { Menu } from "@openrho/ui/menu"
import { useQueryClient } from "@tanstack/solid-query"
import { createMemo, createSignal, For, Show } from "solid-js"
import { isForbiddenError, type AutomationInfo } from "@openrho/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { formatServerError } from "@/runtime/server/errors"
import { sessionLabel, sessionTitle } from "@/session/title"
import { showToast } from "@/shell/notifications/toast"
import { useTabs } from "@/shell/tabs/tabs"
import { InboxSessionMenuItems } from "@/shell/titlebar/inbox"
import { inboxArchived, type InboxEntry } from "@/shell/titlebar/inbox-model"
import { RenameDialog } from "@/shell/titlebar/project-session-row"
import { useOptionalAutomationSource } from "@/automations/source"
import { useOptionalJobSource } from "@/jobs/source"
import { canMove, moveOut, needsChat } from "./chat-automations"
import { below, startedBy } from "./chat-family"
import type { OpenRhoInbox } from "./frame"
import { CommandItems } from "./command-items"
import { CHAT_COMMANDS } from "./doors"
import { GoOnMenuItems } from "./go-on-in/menu"
import { KeepMenuItem } from "./keep-running/menu"
import { tellChat } from "./tell-chat"
import { Glyph } from "./kit"

/** Putting chats away and deleting them, one or several at once. */
export function useChatChores(inbox: () => OpenRhoInbox) {
  const language = useLanguage()
  const dialog = useDialog()
  const jobs = useOptionalJobSource()
  const automations = useOptionalAutomationSource()
  const cache = useQueryClient()
  const name = (entry: InboxEntry) => sessionTitle(entry.session.title) || language.t("openrho.untitled")

  return {
    async archive(entries: readonly InboxEntry[]) {
      const moved = await Promise.all(entries.map(async (entry) => ((await inbox().archive(entry)) ? [entry] : [])))
      const done = moved.flat()

      if (!done.length) return
      showToast({
        title:
          done.length === 1
            ? language.t("openrho.chat.archived")
            : language.t("openrho.chats.archived", { count: done.length }),
        description:
          done.length === 1
            ? language.t("openrho.chat.archived.where", { name: name(done[0]!) })
            : language.t("openrho.chats.archived.where"),
        actions: [
          {
            label: language.t("session.rewind.toast.undo"),
            onClick: () => done.forEach((entry) => void inbox().unarchive(entry)),
          },
        ],
      })
    },
    async takeBack(entries: readonly InboxEntry[]) {
      const moved = await Promise.all(entries.map((entry) => inbox().unarchive(entry)))

      if (moved.some(Boolean)) showToast({ title: language.t("openrho.chat.back") })
    },
    remove(entries: readonly InboxEntry[], done?: () => void) {
      if (!entries.length) return

      // The chats these opened: asked about here, not left standing alone without a word.
      const others = below(inbox().entries(), entries, (entry) => ({
        id: entry.session.id,
        by: startedBy(entry.session.metadata)?.sessionID,
      }))

      // A helper goes with the chat that called it, so one still at work is named before anything is deleted.
      const helpers = () =>
        entries.reduce((sum, entry) => sum + (jobs?.helpersFor(entry.server, entry.session.id) ?? 0), 0)

      // An automation that needs a chat stops at its next run once the chat is gone.
      const automationsOf = (gone: readonly InboxEntry[]) =>
        (automations?.entries() ?? []).flatMap(({ server, row }) => {
          const entry = gone.find((item) => item.server === server && needsChat(row, item.session.id))

          return entry ? [{ row, entry }] : []
        })

      const text = () => {
        const count = helpers()

        if (entries.length > 1)
          return count
            ? language.plural("openrho.chats.delete.helpers", count)
            : language.t("openrho.chats.delete.text")

        return count
          ? language.plural("openrho.chat.delete.helpers", count, { name: name(entries[0]!) })
          : language.t("openrho.chat.delete.text", { name: name(entries[0]!) })
      }

      const remove = async (gone: readonly InboxEntry[], automationsToo: boolean) => {
        const all = automationsOf(gone)
        const kept = automationsToo ? [] : all.filter(({ row }) => canMove(row))
        const now: { name?: string } = {}

        try {
          // First what can be refused: until then nothing is deleted.
          for (const { row, entry } of kept) {
            now.name = row.name
            await moveOut(entry.ctx.sdk.api, row, entry.session)
          }

          now.name = undefined

          for (const item of all) {
            if (!kept.includes(item))
              await item.entry.ctx.sdk.api.experimental.automation.delete({ automationID: item.row.id })
          }
        } catch (cause) {
          // The chat stays: without it the automation would stop, which is what the person was asked about.
          return void showToast({
            variant: "error",
            title: language.t("session.delete.failed.title"),
            description:
              now.name !== undefined && isForbiddenError(cause)
                ? language.t("openrho.chat.delete.automations.refused", { name: now.name })
                : formatServerError(cause, language.t),
          })
        } finally {
          for (const { entry } of all)
            void cache.invalidateQueries({ queryKey: [entry.ctx.sdk.scope, "automations"], exact: true })
        }

        gone.forEach((entry) => void inbox().remove(entry))
      }

      void dialog.show(() => (
        <DeleteChats
          title={
            entries.length === 1
              ? language.t("openrho.chat.delete")
              : language.t("openrho.chats.delete", { count: entries.length })
          }
          text={text()}
          others={others.map(name)}
          automations={(too) => automationsOf([...(too ? others : []), ...entries]).map(({ row }) => row)}
          onConfirm={(too, automationsToo) => {
            done?.()
            void remove([...(too ? others : []), ...entries], automationsToo)
          }}
        />
      ))
    },
  }
}

const NAMED = 3

function DeleteChats(props: {
  title: string
  text: string
  /** The names of the chats that were opened by these. */
  others: readonly string[]
  /** The automations that work in what goes, the others included or not. */
  automations: (others: boolean) => readonly AutomationInfo[]
  onConfirm: (others: boolean, automations: boolean) => void
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const layer = useDialogLayer()
  const [too, setToo] = createSignal(false)
  const [automationsToo, setAutomationsToo] = createSignal(false)
  const all = createMemo(() => props.automations(too()))

  const automations = () =>
    all()
      .filter(canMove)
      .map((row) => row.name)

  const bound = () =>
    all()
      .filter((row) => !canMove(row))
      .map((row) => row.name)

  const names = (all: readonly string[]) =>
    all.length > NAMED
      ? language.t("openrho.chat.delete.others.more", {
          names: all.slice(0, NAMED).join(", "),
          count: all.length - NAMED,
        })
      : all.join(", ")

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup title={props.title} description={props.text} />
      </DialogHeader>
      <Show when={props.others.length}>
        <DialogBody class="openrho-delete-others">
          <Checkbox checked={too()} onChange={setToo} description={names(props.others)}>
            {language.plural("openrho.chat.delete.others", props.others.length)}
          </Checkbox>
        </DialogBody>
      </Show>
      <Show when={automations().length}>
        <DialogBody class="openrho-delete-others">
          <Checkbox
            checked={automationsToo()}
            onChange={setAutomationsToo}
            description={language.plural("openrho.chat.delete.automations.keep", automations().length)}
          >
            {language.plural("openrho.chat.delete.automations", automations().length, { names: names(automations()) })}
          </Checkbox>
        </DialogBody>
      </Show>
      <Show when={bound().length}>
        <DialogBody class="openrho-delete-others">
          <p>{language.plural("openrho.chat.delete.automations.bound", bound().length, { names: names(bound()) })}</p>
        </DialogBody>
      </Show>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={dialog.closing} onClick={() => dialog.close(layer?.id)}>
          {language.t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          disabled={dialog.closing}
          onClick={() => {
            if (dialog.closing) return
            dialog.close(layer?.id)
            props.onConfirm(too(), automationsToo())
          }}
        >
          {language.t("openrho.chat.delete.yes")}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}

/** The newest chats to choose from: more than that, and typing @ in the box finds one by its name. */
const TELL = 12

/** "Write to another chat": the chat passes on what the person writes next. A chat can only reach its own computer's. */
function TellChatItem(props: { inbox: OpenRhoInbox; entry: InboxEntry }) {
  const language = useLanguage()
  const tabs = useTabs()

  const others = () =>
    props.inbox
      .entries()
      .filter(
        (item) =>
          item.server === props.entry.server && item.session.id !== props.entry.session.id && !inboxArchived(item),
      )
      .slice(0, TELL)

  const name = (item: InboxEntry) => sessionTitle(item.session.title) || language.t("openrho.untitled")

  return (
    <Show when={others().length} fallback={<Menu.Item disabled>{language.t("openrho.chat.tell.none")}</Menu.Item>}>
      <Menu.Sub gutter={4} overflowPadding={16} overlap>
        <Menu.SubTrigger>{language.t("openrho.chat.tell")}</Menu.SubTrigger>
        <Menu.Portal>
          <Menu.SubContent class="w-max max-w-[320px]" aria-label={language.t("openrho.chat.tell")}>
            <For each={others()}>
              {(item) => (
                <Menu.Item
                  onSelect={() => {
                    const { server, session } = props.entry

                    tellChat.ask({ sessionID: session.id, to: { id: item.session.id, title: name(item) } })
                    tabs.select(tabs.addSessionTab({ server, sessionId: session.id }))
                  }}
                >
                  <span class="min-w-0 truncate">{name(item)}</span>
                </Menu.Item>
              )}
            </For>
          </Menu.SubContent>
        </Menu.Portal>
      </Menu.Sub>
    </Show>
  )
}

/** What a chat offers: the original's own menu, without pins, which this list has not. */
function ChatMenuItems(props: { inbox: OpenRhoInbox; entry: InboxEntry; onSelect?: () => void }) {
  const language = useLanguage()
  const dialog = useDialog()
  const chores = useChatChores(() => props.inbox)

  return (
    <>
      <InboxSessionMenuItems
        server={props.entry.server}
        session={props.entry.session}
        onRename={() => {
          const entry = props.entry

          void dialog.show(() => (
            <RenameDialog title={sessionLabel(entry.session)} onRename={(title) => props.inbox.rename(entry, title)} />
          ))
        }}
      />
      <Menu.Separator />
      <KeepMenuItem entry={props.entry} />
      <Show when={!inboxArchived(props.entry)}>
        <TellChatItem inbox={props.inbox} entry={props.entry} />
      </Show>
      <GoOnMenuItems entry={props.entry} />
      <Menu.Separator />
      <Show when={props.onSelect}>
        {(select) => <Menu.Item onSelect={() => select()()}>{language.t("openrho.chats.select")}</Menu.Item>}
      </Show>
      <Show
        when={inboxArchived(props.entry)}
        fallback={
          <Menu.Item onSelect={() => void chores.archive([props.entry])}>{language.t("common.archive")}</Menu.Item>
        }
      >
        <Menu.Item onSelect={() => void chores.takeBack([props.entry])}>
          {language.t("openrho.chat.takeBack")}
        </Menu.Item>
      </Show>
      <Menu.Item onSelect={() => chores.remove([props.entry])}>{language.t("common.delete")}…</Menu.Item>
    </>
  )
}

/** The menu of a right-click on a chat in the left bar. */
export function OpenRhoChatMenu(props: { inbox: OpenRhoInbox; entry: InboxEntry; onSelect: () => void }) {
  return (
    <Menu.Context.Portal>
      <Menu.Context.Content>
        <ChatMenuItems inbox={props.inbox} entry={props.entry} onSelect={props.onSelect} />
      </Menu.Context.Content>
    </Menu.Context.Portal>
  )
}

/** The same menu behind the dots: at the top of the open chat, and on a chat in the left bar. */
export function OpenRhoChatMore(props: {
  inbox: OpenRhoInbox
  entry: InboxEntry
  class?: string
  label?: string
  onSelect?: () => void
  /** The menu of the chat that is open, which can do more with it than the list can. */
  open?: boolean
}) {
  const language = useLanguage()

  return (
    <Menu modal={false} placement="bottom-end">
      <Menu.Trigger
        class={`rb-iconbtn rb-clear ${props.class ?? ""}`}
        aria-label={props.label ?? language.t("openrho.more")}
      >
        <Glyph name="dots" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content>
          <Show when={props.open}>
            <CommandItems of={CHAT_COMMANDS} />
            <Menu.Separator />
          </Show>
          <ChatMenuItems inbox={props.inbox} entry={props.entry} onSelect={props.onSelect} />
        </Menu.Content>
      </Menu.Portal>
    </Menu>
  )
}
