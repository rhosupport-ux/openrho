/**
 * Where a desktop thing is in the terminal: a command that runs, something the person does right here, or a place that
 * only the app has, which opens in a browser or on another device.
 */
export type Way =
  | { readonly type: "command"; readonly id: string; readonly name: string }
  | { readonly type: "here"; readonly how: string }
  | { readonly type: "app"; readonly where: string }

export type DesktopThing = {
  readonly name: string
  readonly group: string
  readonly way: Way
  /** One line under the list while the row is chosen. */
  readonly more?: string
  /**
   * The desktop's own names for it: commands of `doors.ts`, `panel:` for a place in its left bar, `settings:` for a
   * page of its settings. `places-desktop.test.ts` fails when the desktop has a name that no row carries.
   */
  readonly covers?: readonly string[]
}

const command = (id: string, name: string): Way => ({ type: "command", id, name })
const here = (how: string): Way => ({ type: "here", how })
const app = (where: string): Way => ({ type: "app", where })

const LEFT = "in the bar on the left"
const PLACES = "under Places in the bar on the left"
const CHAT = "in the menu at the top right of the chat"
const page = (name: string) => app(`Settings, ${name}`)

const chats: readonly Omit<DesktopThing, "group">[] = [
  {
    name: "Chats: find, open, delete",
    way: command("session.list", "/sessions"),
    covers: ["sessions.search", "session.delete", "tab.reopenClosed"],
  },
  { name: "New chat", way: command("session.new", "/new"), covers: ["session.new", "tab.new"] },
  {
    name: "Next and previous chat",
    way: command("session.tab.next", "ctrl+tab"),
    covers: ["session.next", "session.previous", "session.next.unseen", "session.previous.unseen", "tab.close"],
  },
  {
    name: "Put a chat away, and take it back",
    way: app(`Archive chat, ${CHAT}`),
    covers: ["session.archive", "session.unarchive"],
  },
  { name: "For You: what waits for you", way: app(`For You, ${LEFT}`), covers: ["panel:for-you"] },
  {
    name: "Questions: yours and your chats'",
    way: command("questions.list", "/questions"),
    covers: ["panel:questions"],
  },
  { name: "Running work", way: app(`Running, ${PLACES}`), covers: ["panel:running"] },
  { name: "Rooms: several agents in one talk", way: app(`Rooms, ${PLACES}`), covers: ["panel:rooms"] },
  {
    name: "Automations",
    way: app(`Automations, ${PLACES}`),
    more: "To make one, just say so in a chat: every Monday at 9, look at the shop page.",
    covers: ["panel:automations", "automations.open"],
  },
  { name: "Pull requests", way: app(`Pull requests, ${PLACES}`), covers: ["panel:pulls"] },
]

const chat: readonly Omit<DesktopThing, "group">[] = [
  {
    name: "Name this chat",
    way: command("session.rename", "/rename"),
    covers: ["session.rename", "session.title.generate"],
  },
  { name: "Find in this chat", way: command("session.find", "/find"), covers: ["session.search"] },
  {
    name: "Go to a message",
    way: command("session.timeline", "/timeline"),
    covers: ["session.jumpToMessage", "message.next", "message.previous"],
  },
  { name: "Go on from an earlier message", way: command("session.fork", "/fork"), covers: ["session.fork"] },
  { name: "Take the last message back", way: command("session.undo", "/undo"), covers: ["session.undo"] },
  { name: "Bring it again", way: command("session.redo", "/redo"), covers: ["session.redo"] },
  {
    name: "Shorten the chat to go on longer",
    way: command("session.compact", "/compact"),
    covers: ["session.compact"],
  },
  {
    name: "Copy or save the chat",
    way: command("session.export", "/export"),
    covers: ["session.export", "session.copyChat"],
  },
  { name: "Ask on the side", way: command("session.aside", "/btw"), covers: ["btw.ask"] },
  {
    name: "Stop, or let it work in the back",
    way: here("Esc stops it. Ctrl+B sends a long step to the back."),
    covers: ["prompt.stop", "session.background"],
  },
  { name: "Dictate", way: command("session.dictate", "/dictate"), covers: ["prompt.dictate"] },
  { name: "Hear the answer", way: command("session.play", "/play"), covers: ["settings:voice", "settings.voice"] },
  { name: "Call Rho", way: app(`Call Rho, ${CHAT}`), covers: ["voice.call", "voice.talk"] },
  {
    name: "Bring a file or a picture",
    way: here("Type @ and the file's name, or paste the file or its path into the box."),
    covers: ["file.attach", "context.addSelection"],
  },
  { name: "Write in your own editor", way: command("prompt.editor", "/editor"), covers: ["input.focus"] },
  {
    name: "Run a command yourself",
    way: here("Type ! first, then the command."),
    covers: ["prompt.mode.shell", "prompt.mode.normal", "prompt.mode.toggle"],
  },
  { name: "Write to another chat", way: command("session.tell", "/tell") },
  { name: "Say if an answer was good", way: here("Type /good or /bad, or press the thumb under the answer.") },
  { name: "What may it do", way: command("guard.choose", "/may"), covers: ["session.openrho.guard", "settings:guard"] },
  { name: "What it did", way: app(`What it did, ${CHAT}`), covers: ["session.did"] },
  {
    name: "Hand the chat to another model",
    way: app(`Hand it to another model, ${CHAT}`),
    covers: ["session.openrho.handoff"],
  },
  {
    name: "Continue in another program",
    way: app(`the line with its name, ${CHAT}`),
    more: "The program has to be on this computer.",
    covers: ["claude", "codex", "pi", "kimi", "grok"].map((name) => `session.openrho.goOn.${name}`),
  },
  {
    name: "The number of a chat or a project",
    way: command("openrho.debug", "/debug"),
    covers: ["session.copyID", "project.copyID"],
  },
]

const folder: readonly Omit<DesktopThing, "group">[] = [
  {
    name: "Folders and projects",
    way: command("open.menu", "/open"),
    covers: [
      "project.open",
      "project.select",
      "session.location.select",
      "session.location.cycle",
      "settings:projects",
    ],
  },
  { name: "Worktrees", way: command("session.move", "/worktrees"), covers: ["settings:workspaces"] },
  { name: "What changed", way: command("diff.open", "/diff"), covers: ["review.toggle", "review.open"] },
  {
    name: "Terminal",
    way: command("session.terminal", "/terminal"),
    covers: ["terminal.toggle", "terminal.new", "bottom.toggle"],
  },
  {
    name: "Your own terminals, by their short names",
    way: app(`Terminals, ${PLACES}`),
    more: "In a shell: rho terminal claude-a",
    covers: ["terminals.open"],
  },
  {
    name: "Look through the files",
    way: app("Files, in the side panel of a chat"),
    covers: ["file.browse", "file.open", "file.close", "file.tab.new", "file.tab.reopen"],
  },
  {
    name: "Web page beside the chat",
    way: app("Browser, in the side panel of a chat"),
    covers: [
      "browser.open",
      ...[
        "inspect",
        "find",
        "find.next",
        "find.previous",
        "address",
        "newTab",
        "reload",
        "reloadPage",
        "hardReload",
      ].map((name) => `browser.${name}`),
      "browser.toggleToolbar",
    ],
  },
  { name: "Languages of a project", way: page("Projects, Language servers"), covers: ["settings:languages"] },
]

const helpers: readonly Omit<DesktopThing, "group">[] = [
  { name: "Choose an agent", way: command("agent.list", "/agents"), covers: ["agent.cycle", "agent.cycle.reverse"] },
  { name: "Make or change an agent", way: app(`Agents, ${PLACES}`), covers: ["panel:agents"] },
  { name: "Use a skill", way: command("prompt.skills", "/skills") },
  { name: "Switch skills on and off, write one", way: app(`Skills, ${PLACES}`), covers: ["panel:skills"] },
  {
    name: "Memory",
    way: app(`Memory, ${PLACES}`),
    more: "In a shell: rho memory",
    covers: ["panel:memory"],
  },
  {
    name: "Marketplace",
    way: command("market.open", "/market"),
    more: "Connectors and add-ons can be added right here.",
    covers: [
      "server.marketplace",
      "panel:front",
      "panel:connectors",
      "panel:search",
      "panel:files",
      "panel:business",
      "panel:addons",
    ],
  },
  { name: "Connectors: on, off, sign in", way: command("mcp.list", "/mcps"), covers: ["mcp.toggle"] },
  {
    name: "Tools: pictures, 3D, voice, search",
    way: app(`Tools, ${PLACES}`),
    more: "In a chat you can just ask for any of them.",
    covers: ["panel:tools"],
  },
  {
    name: "Pictures, 3D and voices we make",
    way: app(`Marketplace, ${LEFT}`),
    more: "In a chat you can just ask for a picture.",
    covers: ["panel:pictures", "panel:make3d", "panel:talk"],
  },
  { name: "Servers for rent", way: app(`Marketplace, Servers, ${LEFT}`), covers: ["panel:servers"] },
  { name: "Our apps", way: app(`Marketplace, Our apps, ${LEFT}`), covers: ["panel:apps"] },
]

const models: readonly Omit<DesktopThing, "group">[] = [
  { name: "Choose a model", way: command("model.list", "/models"), covers: ["model.choose", "settings:models"] },
  {
    name: "How long it thinks",
    way: command("variant.list", "/variants"),
    covers: ["model.variant.cycle", "model.speed.fast", "model.speed.cycle"],
  },
  { name: "A model for each helper", way: page("Roles"), covers: ["settings:roles"] },
  { name: "Our models and what they cost", way: app(`Marketplace, Models, ${LEFT}`), covers: ["panel:models"] },
  { name: "Models on this computer", way: page("Models") },
  {
    name: "Sign in, API keys",
    way: command("provider.connect", "/connect"),
    covers: ["provider.connect", "panel:keys", "settings:providers"],
  },
  {
    name: "Credit and your account",
    way: command("rho.account", "/account"),
    covers: ["panel:credit"],
  },
  { name: "What was used", way: command("stats.open", "/stats") },
  { name: "Plans", way: app(`Marketplace, Plans, ${LEFT}`), covers: ["panel:plans"] },
  {
    name: "Secrets: names, add, remove",
    way: page("Secrets"),
    more: "A secret's value is never shown, here or there.",
    covers: ["secret.set", "settings:secrets"],
  },
]

const computer: readonly Omit<DesktopThing, "group">[] = [
  { name: "Open the app here or on your phone", way: command("server.pair", "/pair"), covers: ["pairing.open"] },
  { name: "This chat on your phone", way: command("session.remote", "/remote-control") },
  {
    name: "This whole computer on your phone",
    way: here("Type /remote-control computer. It asks before anything opens."),
    more: "/remote-control computer off ends it.",
  },
  {
    name: "Your computers and phones",
    way: app(`Machines, ${PLACES}`),
    more: "In a shell: rho machine",
    covers: ["panel:machines", "ssh.add", "settings:servers"],
  },
  {
    name: "Settings",
    way: command("openrho.settings", "/settings"),
    covers: [
      "settings.open",
      "settings.search.focus",
      "settings:general",
      "settings:notifications",
      "settings:experimental",
    ],
  },
  { name: "Colors", way: command("theme.switch", "/themes"), covers: ["settings:appearance"] },
  { name: "Memory and disk", way: page("Memory and disk"), covers: ["settings:memory-disk"] },
  {
    name: "Every command, and its keys",
    way: command("command.palette.show", "ctrl+p"),
    covers: ["command.palette", "commands.search", "settings:shortcuts"],
  },
  { name: "Update OpenRho", way: command("openrho.update", "/update"), covers: ["updater.check"] },
  { name: "About, and the log", way: command("openrho.status", "/status"), covers: ["settings:about", "logs.export"] },
  { name: "Meet us, get help", way: command("help.show", "/help"), covers: ["settings:meet"] },
]

const grouped = (group: string, things: readonly Omit<DesktopThing, "group">[]) =>
  things.map((thing) => ({ ...thing, group }))

/** Everything the desktop has, each with its way in the terminal. */
export const DESKTOP: readonly DesktopThing[] = [
  ...grouped("Chats and work", chats),
  ...grouped("In a chat", chat),
  ...grouped("Folder", folder),
  ...grouped("Agents and add-ons", helpers),
  ...grouped("Models and money", models),
  ...grouped("This computer", computer),
]

/** The short word at the right of a row. */
export const wayName = (way: Way) =>
  way.type === "command" ? way.name : way.type === "here" ? "right here" : "in the app"

/** The sentence under the list. */
export function wayWords(thing: DesktopThing) {
  const way = thing.way
  const first =
    way.type === "command"
      ? `Enter opens it. Or type ${way.name}.`
      : way.type === "here"
        ? way.how
        : `In the app: ${way.where}.`
  return thing.more ? `${first} ${thing.more}` : first
}
