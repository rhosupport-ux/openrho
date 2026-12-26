import HomeFooter from "../feature-plugins/home/footer"
import PromptBtw from "../feature-plugins/prompt/btw"
import PromptTell from "../feature-plugins/prompt/tell"
import PromptFooter from "../feature-plugins/prompt/footer"
import PromptDictate from "../feature-plugins/prompt/dictate"
import PromptRemote from "../feature-plugins/prompt/remote"
import PromptQuestions from "../feature-plugins/prompt/questions"
import PromptPlay from "../feature-plugins/prompt/play"
import Desktop from "../feature-plugins/places/desktop"
import Panels from "../feature-plugins/session/panels"
import SidebarContext from "../feature-plugins/sidebar/context"
import SidebarFooter from "../feature-plugins/sidebar/footer"
import SidebarMcp from "../feature-plugins/sidebar/mcp"
import SidebarTodo from "../feature-plugins/sidebar/todo"
import DiffViewer from "../feature-plugins/system/diff-viewer"
import Market from "../feature-plugins/system/market"
import Notifications from "../feature-plugins/system/notifications"
import Plugins from "../feature-plugins/system/plugins"
import Storybook from "../feature-plugins/system/storybook"
import Stats from "../feature-plugins/system/stats"
import Latex from "@openrho/latex/plugin"
import Merman from "@openrho/merman/plugin"

export const builtins = [
  HomeFooter,
  PromptFooter,
  PromptBtw,
  PromptTell,
  PromptPlay,
  PromptDictate,
  PromptRemote,
  PromptQuestions,
  Desktop,
  SidebarContext,
  SidebarMcp,
  SidebarTodo,
  SidebarFooter,
  Notifications,
  Plugins,
  Market,
  Stats,
  Merman,
  Latex,
  Panels,
  // The storybook is a development tool; keep its route and palette commands out of
  // normal launches and register it only for OPENRHO_STORY runs.
  ...(process.env.OPENRHO_STORY ? [Storybook] : []),
  DiffViewer,
]
