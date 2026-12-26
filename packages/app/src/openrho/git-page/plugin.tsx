import type { Entry } from "@openrho/plugin/gui/host"
import { MenuItem, Plugin } from "@openrho/plugin/gui"
import { BuiltinPanel, type BuiltinPanelTab } from "@openrho/plugin/gui/builtin"
import { useLanguage } from "@/runtime/i18n/language"
import { GitPage } from "./page"

/** The Git tab's key: `${plugin}:${tab id}`. */
export const GIT_TAB = "git:changes"

const setup: Plugin.Setup = (ctx) => {
  const language = useLanguage()

  const open = () => {
    const session = ctx.sessions.current()

    if (!session || ctx.layout.narrow()) return
    ctx.layout.open(GIT_TAB, session, { tab: "select" })
  }

  // A launcher of the side panel's + menu and empty state, beside Review and Browser, as Review registers its own.
  ctx.add(MenuItem, (): MenuItem | undefined => {
    const session = ctx.sessions.current()

    if (!session || ctx.layout.narrow()) return undefined

    return {
      menu: "session.panel",
      id: "open",
      title: language.t("openrho.side.git"),
      icon: "branch",
      order: 12,
      opened: ctx.layout.state(GIT_TAB, session) !== "closed",
      run: open,
    }
  })

  const tab = (): BuiltinPanelTab => ({
    id: "changes",
    title: language.t("openrho.git.title"),
    closable: "compact",
  })

  ctx.add(BuiltinPanel, {
    id: "changes",
    region: "side",
    list: () => [tab()],
    render: (input) => <GitPage screen={input.screen} session={input.session} />,
  })
}

/** OpenRho's own Git page, a built-in beside Review: the side panel's menu entry and its tab. */
export const gitPlugin: Entry = {
  id: "git",
  windowEntry: () => Promise.resolve({ default: setup }),
}
