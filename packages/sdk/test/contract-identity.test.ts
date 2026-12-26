import { expect, test } from "bun:test"
import { EnvironmentDriver } from "@openrho/core/environment/driver"
import { EnvironmentFiles } from "@openrho/core/environment/files"
import { Location as CoreLocation } from "@openrho/core/location"
import { Identity } from "@openrho/core/machine/identity"
import { WorkerClient } from "@openrho/core/machine/worker-client"
import { WorkspaceDriver } from "@openrho/core/workspace/driver"
import { SessionInbox as CoreSessionInbox } from "@openrho/core/session/inbox"
import { SessionMessage as CoreSessionMessage } from "@openrho/core/session/message"
import { Agent } from "@openrho/schema/agent"
import { Config } from "@openrho/schema/config"
import { Environment } from "@openrho/schema/environment"
import { Event } from "@openrho/schema/event"
import { Location } from "@openrho/schema/location"
import { Model } from "@openrho/schema/model"
import { Project } from "@openrho/schema/project"
import { Provider } from "@openrho/schema/provider"
import { WebSearch } from "@openrho/schema/websearch"
import { Session } from "@openrho/schema/session"
import { SessionInbox } from "@openrho/schema/session-inbox"
import { SessionMessage } from "@openrho/schema/session-message"
import { Tool } from "@openrho/schema/tool"
import { Workspace } from "@openrho/schema/workspace"
import { Worktree } from "@openrho/schema/worktree"
import { Api } from "@openrho/server/api"
import { ClientApi } from "@openrho/protocol/client"

const SDK = await import("../src/index")
const SDKEffect = await import("../src/effect")
const CoreAgent = await import("@openrho/core/agent")
const CoreEnvironment = await import("@openrho/core/environment/index")
const CoreTool = await import("@openrho/core/tool")
const CoreWorkspace = await import("@openrho/core/workspace")
const CoreModel = await import("@openrho/core/model")
const CoreProject = await import("@openrho/core/project")
const CoreSession = await import("@openrho/core/session")
const CoreWorktree = await import("@openrho/core/worktree")

test("re-exports canonical contracts directly from Schema", () => {
  expect(SDK.Agent).toBe(Agent)
  expect(SDK.Config).toBe(Config)
  expect(SDK.Environment).toBe(Environment)
  expect(SDK.Event).toBe(Event)
  expect(SDK.Model).toBe(Model)
  expect(SDK.WebSearch).toBe(WebSearch)
  expect(SDK.Session).toBe(Session)
  expect(SDK.Worktree).toBe(Worktree)
  expect(SDK.Workspace).toBe(Workspace)
  expect(SDK.Tool.RegistrationError).toBe(Tool.RegistrationError)
  expect(SDKEffect.Tool.RegistrationError).toBe(Tool.RegistrationError)
  expect(Object.keys(SDK).sort()).toEqual([
    "AbsolutePath",
    "Agent",
    "ClientError",
    "Command",
    "Config",
    "Credential",
    "Environment",
    "Event",
    "FileSystem",
    "Integration",
    "Location",
    "Model",
    "OpenRho",
    "Permission",
    "PermissionSaved",
    "Project",
    "Prompt",
    "PromptInput",
    "Provider",
    "Pty",
    "Question",
    "Reference",
    "RelativePath",
    "Session",
    "SessionInbox",
    "SessionMessage",
    "Skill",
    "Tool",
    "WebSearch",
    "Workspace",
    "Worktree",
  ])
})

test("Core and Server reuse the authoritative Schema and Protocol values", () => {
  expect(CoreAgent.ID).toBe(Agent.ID)
  expect(CoreLocation.Ref).toBe(Location.Ref)
  expect(CoreModel.Ref).toBe(Model.Ref)
  expect(CoreSession.Info).toBe(Session.Info)
  expect(CoreProject.Current).toBe(Project.Current)
  expect(CoreWorktree.DirectoryUnavailableError).toBeDefined()
  expect(CoreWorktree.List).toBe(Worktree.List)
  expect(CoreWorktree.Info).toBe(Worktree.Info)
  expect(CoreSessionInbox.Item).toBe(SessionInbox.Item)
  expect(CoreSessionInbox.User).toBe(SessionInbox.User)
  expect(CoreSessionInbox.Synthetic).toBe(SessionInbox.Synthetic)
  expect(CoreSessionMessage.Info).toBe(SessionMessage.Info)
  expect(CoreSessionMessage.AssistantText).toBe(SessionMessage.AssistantText)
  expect(CoreEnvironment.ID).toBe(Environment.ID)
  expect(CoreEnvironment.localID).toBe(Environment.localID)
  expect(CoreEnvironment.Place).toBe(Environment.Place)
  expect(CoreEnvironment.NotFound).toBe(Environment.NotFound)
  expect(CoreEnvironment.WrongKind).toBe(Environment.WrongKind)
  expect(CoreEnvironment.Failed).toBe(Environment.Failed)
  expect(CoreWorkspace.Info).toBe(Workspace.Info)
  expect(CoreWorkspace.NotFound).toBe(Workspace.NotFound)
  expect(CoreWorkspace.CreateConflict).toBe(Workspace.CreateConflict)
  expect(WorkspaceDriver.Binding).toBe(Workspace.Binding)
  expect(WorkspaceDriver.Error).toBe(Workspace.ProviderError)
  expect(WorkspaceDriver.ProviderNotFound).toBe(Workspace.ProviderNotFound)
  expect(CoreTool.RegistrationError).toBe(Tool.RegistrationError)
  expect(Api.groups["server.session"].identifier).toBe("server.session")
  expect(Api.groups["server.project"].identifier).toBe("server.project")
  expect(Object.keys(ClientApi.groups)).toEqual(Object.keys(Api.groups))
  expect(Session.ID.create()).toStartWith("ses_")
  expect(String(Project.ID.global)).toBe("global")
  expect(String(Provider.ID.anthropic)).toBe("anthropic")
  expect(Workspace.ID.create()).toStartWith("wrk_")
})


test("re-exports workspace and environment driver contracts from @openrho/sdk/effect", () => {
  expect(SDKEffect.WorkspaceDriver).toBe(WorkspaceDriver)
  expect(SDKEffect.EnvironmentDriver).toBe(EnvironmentDriver)
  expect(SDKEffect.EnvironmentFiles).toBe(EnvironmentFiles)
  expect(SDKEffect.Identity).toBe(Identity)
  expect(SDKEffect.WorkerClient).toBe(WorkerClient)
})
