/**
 * Nothing the app can do stays without a visible button. This names, for every command the app registers, the place on
 * screen where a person finds it. `e2e/regression/openrho-doors.spec.ts` reads the app's own list of commands
 * (Settings, Shortcuts) and fails on one that is missing here.
 */

/** Lines of the menu at the top right of an open chat. */
export const CHAT_COMMANDS = [
  { id: "session.search", words: "openrho.chat.find" },
  { id: "session.jumpToMessage", words: "openrho.chat.goTo" },
  { id: "session.did", words: "openrho.guard.did" },
  { id: "session.fork", words: "openrho.chat.fork" },
  { id: "session.openrho.handoff", words: "openrho.chat.handoff" },
  { id: "voice.call", words: "openrho.talk.call" },
] as const

/** Buttons of Settings, About. */
export const ABOUT_COMMANDS = [{ id: "logs.export", words: "openrho.about.log" }] as const

type Place =
  | "chat menu"
  | "chat top"
  | "message"
  | "message box"
  | "left bar"
  | "side panel"
  | "browser"
  | "settings"
  | "machines"
  | "new chat"

/** Where each command is found. */
export const DOORS = {
  ...Object.fromEntries(CHAT_COMMANDS.map((item) => [item.id, "chat menu" as const])),
  ...Object.fromEntries(ABOUT_COMMANDS.map((item) => [item.id, "settings" as const])),

  // The Updates group of Settings, About has its own button.
  "updater.check": "settings",

  "session.rename": "chat menu",
  "session.title.generate": "chat menu",
  "session.copyID": "chat menu",
  "project.copyID": "chat menu",
  "session.export": "chat menu",
  "session.copyChat": "chat menu",
  "session.archive": "chat menu",
  "session.unarchive": "chat menu",
  "session.delete": "chat menu",

  "session.undo": "message",
  "session.redo": "message",
  "session.background": "message",
  "context.addSelection": "message",
  "message.next": "message",
  "message.previous": "message",

  "session.openrho.guard": "chat top",
  "session.openrho.goOn.claude": "chat menu",
  "session.openrho.goOn.codex": "chat menu",
  "session.openrho.goOn.pi": "chat menu",
  "session.openrho.goOn.kimi": "chat menu",
  "session.openrho.goOn.grok": "chat menu",
  "input.focus": "message box",
  "file.attach": "message box",
  "secret.set": "message box",
  "btw.ask": "message box",
  "voice.talk": "message box",
  "agent.cycle": "message box",
  "agent.cycle.reverse": "message box",
  "model.choose": "message box",
  "model.variant.cycle": "message box",
  "model.speed.fast": "message box",
  "model.speed.cycle": "message box",
  "session.compact": "message box",
  "prompt.dictate": "message box",
  "prompt.mode.shell": "message box",
  "prompt.mode.normal": "message box",
  "prompt.mode.toggle": "message box",
  "prompt.stop": "message box",

  "tab.new": "left bar",
  "session.new": "left bar",
  "session.next": "left bar",
  "session.previous": "left bar",
  "session.next.unseen": "left bar",
  "session.previous.unseen": "left bar",
  "tab.reopenClosed": "left bar",
  "command.palette": "left bar",
  "commands.search": "left bar",
  "sessions.search": "left bar",
  "automations.open": "left bar",
  "terminals.open": "left bar",
  "server.marketplace": "left bar",
  "provider.connect": "left bar",
  "mcp.toggle": "left bar",
  "settings.open": "left bar",

  "review.toggle": "chat top",
  "browser.open": "chat top",
  "review.open": "side panel",
  "terminal.toggle": "side panel",
  "terminal.new": "side panel",
  "file.browse": "side panel",
  "file.open": "side panel",
  "tab.close": "side panel",
  "bottom.toggle": "side panel",
  "file.close": "side panel",
  "file.tab.new": "side panel",
  "file.tab.reopen": "side panel",

  "browser.inspect": "browser",
  "browser.find": "browser",
  "browser.find.next": "browser",
  "browser.find.previous": "browser",
  "browser.address": "browser",
  "browser.newTab": "browser",
  "browser.reload": "browser",
  "browser.reloadPage": "browser",
  "browser.hardReload": "browser",
  "browser.toggleToolbar": "browser",

  "settings.search.focus": "settings",
  // Voice in the list of Settings; the gear on the talk's card opens the same page.
  "settings.voice": "settings",
  "pairing.open": "machines",
  "ssh.add": "machines",
  "project.open": "new chat",
  "project.select": "new chat",
  "session.location.select": "new chat",
  "session.location.cycle": "new chat",
} satisfies Record<string, Place>

/** Commands no person needs a button for, each with its reason. */
export const NO_DOOR = {
  "debug.toggle": "For the people who build OpenRho.",
  "debug.heap": "For the people who build OpenRho.",
  "tab.closeSession": "The frame has no tabs of chats to close.",
  "home.toggle": "The frame has no other home than New chat.",
  "common.goBack": "Every place is one press away in the left bar.",
  "common.goForward": "Every place is one press away in the left bar.",
  "settings.openWindow": "The gear opens Settings; a second window of it is a convenience of the keyboard.",
  "config.reload": "What is changed in the app takes effect by itself; this is for files changed by hand.",
  "details.toggle": "Its content has places of its own: Connectors, Skills, and the chat's menu.",
} satisfies Record<string, string>
