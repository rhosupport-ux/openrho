import { NodeFileSystem } from "@effect/platform-node"
import { compile, emitEffectImported, emitEffectShape, emitPromise, write } from "@openrho/httpapi-codegen"
import {
  ClientApi,
  clientNamespace,
  deprecatedClientPaths,
  effectOmitEndpoints,
  groupNames,
  promiseOmitEndpoints,
} from "@openrho/protocol/client"
import { Agent } from "@openrho/schema/agent"
import { Artifact } from "@openrho/schema/artifact"
import { Automation } from "@openrho/schema/automation"
import { BlobStore } from "@openrho/schema/blob-store"
import { Command } from "@openrho/schema/command"
import { Config } from "@openrho/schema/config"
import { Credential } from "@openrho/schema/credential"
import { EnvSecret } from "@openrho/schema/env-secret"
import { Event } from "@openrho/schema/event"
import { EventLog } from "@openrho/schema/event-log"
import { FileDiff } from "@openrho/schema/file-diff"
import { FileSystem } from "@openrho/schema/filesystem"
import { Form } from "@openrho/schema/form"
import { Generate } from "@openrho/schema/generate"
import { Guard } from "@openrho/schema/guard"
import { Instruction } from "@openrho/schema/instruction"
import { InstructionEntry } from "@openrho/schema/instruction-entry"
import { Integration } from "@openrho/schema/integration"
import { Job } from "@openrho/schema/job"
import { Location } from "@openrho/schema/location"
import { Mcp } from "@openrho/schema/mcp"
import { Model } from "@openrho/schema/model"
import { Money } from "@openrho/schema/money"
import { Permission } from "@openrho/schema/permission"
import { PermissionSaved } from "@openrho/schema/permission-saved"
import { Plugin } from "@openrho/schema/plugin"
import { Project } from "@openrho/schema/project"
import { Worktree } from "@openrho/schema/worktree"
import { AgentAttachment, FileAttachment, Prompt, PromptMention } from "@openrho/schema/prompt"
import { PromptInput } from "@openrho/schema/prompt-input"
import { Provider } from "@openrho/schema/provider"
import { Pty } from "@openrho/schema/pty"
import { Push } from "@openrho/schema/push"
import { PtyTicket } from "@openrho/schema/pty-ticket"
import { Question } from "@openrho/schema/question"
import { QuestionList } from "@openrho/schema/question-list"
import { Reference } from "@openrho/schema/reference"
import { Room } from "@openrho/schema/room"
import { AbsolutePath, RelativePath } from "@openrho/schema/schema"
import { Session } from "@openrho/schema/session"
import { SessionContextUsage } from "@openrho/schema/session-context-usage"
import { SessionMessage } from "@openrho/schema/session-message"
import { SessionInbox } from "@openrho/schema/session-inbox"
import { Shell } from "@openrho/schema/shell"
import { Skill } from "@openrho/schema/skill"
import { Snapshot } from "@openrho/schema/snapshot"
import { UsageLimits } from "@openrho/schema/usage-limits"
import { Vcs } from "@openrho/schema/vcs"
import { WebSearch } from "@openrho/schema/websearch"
import { Workspace } from "@openrho/schema/workspace"
import { Effect, Schema } from "effect"
import { fileURLToPath } from "url"

const promiseContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: promiseOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectContract = compile(ClientApi, {
  groupNames,
  omitEndpoints: effectOmitEndpoints,
  namespace: clientNamespace,
  aliases: deprecatedClientPaths,
})
const effectTypeReferences = [
  ...namespaceTypes("Agent", "@openrho/schema/agent", Agent),
  ...namespaceTypes("Artifact", "@openrho/schema/artifact", Artifact),
  ...namespaceTypes("Guard", "@openrho/schema/guard", Guard),
  ...namespaceTypes("QuestionList", "@openrho/schema/question-list", QuestionList),
  ...namespaceTypes("Room", "@openrho/schema/room", Room),
  ...namespaceTypes("BlobStore", "@openrho/schema/blob-store", BlobStore),
  ...namespaceTypes("Automation", "@openrho/schema/automation", Automation),
  ...namespaceTypes("Command", "@openrho/schema/command", Command),
  ...namespaceTypes("Config", "@openrho/schema/config", Config),
  ...namespaceTypes("Credential", "@openrho/schema/credential", Credential),
  ...namespaceTypes("EnvSecret", "@openrho/schema/env-secret", EnvSecret),
  ...namespaceTypes("Event", "@openrho/schema/event", Event),
  ...namespaceTypes("EventLog", "@openrho/schema/event-log", EventLog),
  ...namespaceTypes("FileDiff", "@openrho/schema/file-diff", FileDiff),
  ...namespaceTypes("FileSystem", "@openrho/schema/filesystem", FileSystem),
  ...namespaceTypes("Form", "@openrho/schema/form", Form),
  ...namespaceTypes("Generate", "@openrho/schema/generate", Generate),
  ...namespaceTypes("Instruction", "@openrho/schema/instruction", Instruction),
  ...namespaceTypes("InstructionEntry", "@openrho/schema/instruction-entry", InstructionEntry),
  ...namespaceTypes("Integration", "@openrho/schema/integration", Integration),
  ...namespaceTypes("Job", "@openrho/schema/job", Job),
  typeReference("Location.PublicRef", "@openrho/schema/location", Location.PublicRef),
  typeReference("Location.PublicInfo", "@openrho/schema/location", Location.PublicInfo),
  ...namespaceTypes("Mcp", "@openrho/schema/mcp", Mcp),
  ...namespaceTypes("Model", "@openrho/schema/model", Model),
  ...namespaceTypes("Money", "@openrho/schema/money", Money),
  ...namespaceTypes("Permission", "@openrho/schema/permission", Permission),
  ...namespaceTypes("PermissionSaved", "@openrho/schema/permission-saved", PermissionSaved),
  ...namespaceTypes("Plugin", "@openrho/schema/plugin", Plugin),
  ...namespaceTypes("Project", "@openrho/schema/project", Project),
  ...namespaceTypes("Worktree", "@openrho/schema/worktree", Worktree),
  ...namespaceTypes("PromptInput", "@openrho/schema/prompt-input", PromptInput),
  ...namespaceTypes("Provider", "@openrho/schema/provider", Provider),
  ...namespaceTypes("Pty", "@openrho/schema/pty", Pty),
  ...namespaceTypes("Push", "@openrho/schema/push", Push),
  ...namespaceTypes("PtyTicket", "@openrho/schema/pty-ticket", PtyTicket),
  ...namespaceTypes("Question", "@openrho/schema/question", Question),
  ...namespaceTypes("Reference", "@openrho/schema/reference", Reference),
  ...namespaceTypes("Session", "@openrho/schema/session", Session),
  ...namespaceTypes("SessionContextUsage", "@openrho/schema/session-context-usage", SessionContextUsage),
  ...namespaceTypes("SessionMessage", "@openrho/schema/session-message", SessionMessage),
  ...namespaceTypes("SessionInbox", "@openrho/schema/session-inbox", SessionInbox),
  ...namespaceTypes("Shell", "@openrho/schema/shell", Shell),
  ...namespaceTypes("Skill", "@openrho/schema/skill", Skill),
  ...namespaceTypes("Snapshot", "@openrho/schema/snapshot", Snapshot),
  ...namespaceTypes("UsageLimits", "@openrho/schema/usage-limits", UsageLimits),
  ...namespaceTypes("Vcs", "@openrho/schema/vcs", Vcs),
  ...namespaceTypes("WebSearch", "@openrho/schema/websearch", WebSearch),
  ...namespaceTypes("Workspace", "@openrho/schema/workspace", Workspace),
  typeReference("Prompt", "@openrho/schema/prompt", Prompt),
  typeReference("PromptMention", "@openrho/schema/prompt", PromptMention),
  typeReference("FileAttachment", "@openrho/schema/prompt", FileAttachment),
  typeReference("AgentAttachment", "@openrho/schema/prompt", AgentAttachment),
  typeReference("AbsolutePath", "@openrho/schema/schema", AbsolutePath),
  typeReference("RelativePath", "@openrho/schema/schema", RelativePath),
]

await Effect.runPromise(
  Effect.all(
    [
      write(
        emitPromise(promiseContract, {
          mutableOutputs: true,
        }),
        fileURLToPath(new URL("../src/promise/generated", import.meta.url)),
      ),
      write(
        emitEffectImported(effectContract, {
          module: "../../contract",
          api: "ClientApi",
          shapeModule: "../api/api.js",
        }),
        fileURLToPath(new URL("../src/effect/generated", import.meta.url)),
      ),
      write(
        emitEffectShape(effectContract, {
          typeReferences: effectTypeReferences,
          outputTypes: {
            "event.subscribe": {
              name: "OpenRhoEvent",
              import: 'import type { OpenRhoEvent } from "@openrho/protocol/groups/event"',
            },
          },
        }),
        fileURLToPath(new URL("../src/effect/api", import.meta.url)),
      ),
    ],
    { concurrency: 3, discard: true },
  ).pipe(Effect.provide(NodeFileSystem.layer)),
)

function namespaceTypes(namespace: string, module: string, values: object) {
  return Object.entries(values).flatMap(([name, schema]) =>
    Schema.isSchema(schema) ? [typeReference(`${namespace}.${name}`, module, schema)] : [],
  )
}

function typeReference(name: string, module: string, schema: Schema.Top) {
  return {
    schema,
    name,
    import: `import type { ${name.split(".")[0]} } from ${JSON.stringify(module)}`,
  }
}
