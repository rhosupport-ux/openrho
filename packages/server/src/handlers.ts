import { Layer } from "effect"
import { GenerateHandler } from "./handlers/generate"
import { VoiceHandler } from "./handlers/voice"
import { MessageHandler } from "./handlers/message"
import { ModelHandler } from "./handlers/model"
import { ProviderHandler } from "./handlers/provider"
import { SessionHandler } from "./handlers/session"
import { GuardHandler } from "./handlers/guard"
import { NoticeRulesHandler } from "./handlers/notice-rules"
import { QuestionHandler } from "./handlers/question"
import { RoomHandler } from "./handlers/room"
import { PermissionHandler } from "./handlers/permission"
import { FileSystemHandler } from "./handlers/fs"
import { FormHandler } from "./handlers/form"
import { CommandHandler } from "./handlers/command"
import { SkillHandler } from "./handlers/skill"
import { RpcHandler } from "./handlers/rpc"
import { EventHandler } from "./handlers/event"
import { AgentHandler } from "./handlers/agent"
import { PluginHandler } from "./handlers/plugin"
import { ServerHandler } from "./handlers/server"
import { KeyDoorHandler } from "./handlers/key-door"
import { GitHubHandler } from "./handlers/github"
import { LocalModelHandler } from "./handlers/local-model"
import { MachineMemoryHandler } from "./handlers/machine-memory"
import { SharingHandler } from "./handlers/sharing"
import { DebugHandler } from "./handlers/debug"
import { PtyHandler } from "./handlers/pty"
import { PersistentPtyHandler } from "./handlers/persistent-pty"
import { ShellHandler } from "./handlers/shell"
import { ReferenceHandler } from "./handlers/reference"
import { LocationHandler } from "./handlers/location"
import { IntegrationHandler } from "./handlers/integration"
import { WebSearchHandler } from "./handlers/websearch"
import { UsageHandler } from "./handlers/usage"
import { FlagHandler } from "./handlers/flag"
import { MemoryHandler } from "./handlers/memory"
import { McpHandler } from "./handlers/mcp"
import { CredentialHandler } from "./handlers/credential"
import { ProjectHandler } from "./handlers/project"
import { WorktreeHandler } from "./handlers/worktree"
import { VcsHandler } from "./handlers/vcs"
import { MigrationHandler } from "./handlers/migration"
import { RhobearHandler } from "./handlers/rhobear"
import { ConfigHandler } from "./handlers/config"
import { NextAsksHandler } from "./handlers/next-asks"

export const handlers = Layer.mergeAll(
  ServerHandler,
  KeyDoorHandler,
  GitHubHandler,
  LocalModelHandler,
  MachineMemoryHandler,
  SharingHandler,
  DebugHandler,
  MigrationHandler,
  RhobearHandler,
  LocationHandler,
  AgentHandler,
  PluginHandler,
  SessionHandler,
  NextAsksHandler,
  MessageHandler,
  ModelHandler,
  GenerateHandler,
  VoiceHandler,
  ProviderHandler,
  IntegrationHandler,
  WebSearchHandler,
  UsageHandler,
  FlagHandler,
  MemoryHandler,
  McpHandler,
  CredentialHandler,
  ProjectHandler,
  FormHandler,
  PermissionHandler,
  GuardHandler,
  NoticeRulesHandler,
  QuestionHandler,
  RoomHandler,
  FileSystemHandler,
  CommandHandler,
  SkillHandler,
  RpcHandler,
  // Its feed comes from the routes, which share it: the server info and the idle exit count its streams.
  EventHandler,
  PtyHandler,
  PersistentPtyHandler,
  ShellHandler,
  ReferenceHandler,
  WorktreeHandler,
  VcsHandler,
  ConfigHandler,
)
