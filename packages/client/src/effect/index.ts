// TODO: Keep additional network capabilities inside Schema and Protocol as the client grows; /effect must never import
// Core or Server. Preserve these datatype exports so internal model reorganizations do not require caller migrations.
import type { Effect } from "effect"
import type { OpenRho } from "./client.js"

export * from "./generated/index"
export { OpenRho } from "./client.js"
export type {
  AgentApi,
  AppApi,
  CommandApi,
  ConfigApi,
  EventApi,
  IntegrationApi,
  ModelApi,
  PluginApi,
  ProviderApi,
  ReferenceApi,
  RpcApi,
  RpcClient,
  WebSearchApi,
  SessionApi,
  SkillApi,
} from "./api.js"
export { Agent } from "@openrho/schema/agent"
export { Command } from "@openrho/schema/command"
export { Config } from "@openrho/schema/config"
export { Credential } from "@openrho/schema/credential"
export { Event } from "@openrho/schema/event"
export { EventLog } from "@openrho/schema/event-log"
export { FileSystem } from "@openrho/schema/filesystem"
export { Form } from "@openrho/schema/form"
export { Integration } from "@openrho/schema/integration"
export { Location } from "@openrho/schema/location"
export { Model } from "@openrho/schema/model"
export { Permission } from "@openrho/schema/permission"
export { PermissionSaved } from "@openrho/schema/permission-saved"
export { Project } from "@openrho/schema/project"
export { Worktree } from "@openrho/schema/worktree"
export { Vcs } from "@openrho/schema/vcs"
export { Provider } from "@openrho/schema/provider"
export { Pty } from "@openrho/schema/pty"
export { Question } from "@openrho/schema/question"
export { Reference } from "@openrho/schema/reference"
export { WebSearch } from "@openrho/schema/websearch"
export { AbsolutePath, RelativePath } from "@openrho/schema/schema"
export { Session } from "@openrho/schema/session"
export { SessionInbox } from "@openrho/schema/session-inbox"
export { SessionMessage } from "@openrho/schema/session-message"
export { Skill } from "@openrho/schema/skill"
export { Prompt } from "@openrho/schema/prompt"
export { PromptInput } from "@openrho/schema/prompt-input"
export type { OpenRhoEvent } from "@openrho/protocol/groups/event"
export type OpenRhoClient = Effect.Success<ReturnType<typeof OpenRho.make>>
