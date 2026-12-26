import { Agent } from "@openrho/core/agent"
import { App } from "@openrho/core/app"
import { Artifact } from "@openrho/core/artifact"
import { BlobStore } from "@openrho/core/blob-store"
import { AISDK } from "@openrho/core/aisdk"
import { Automation } from "@openrho/core/automation"
import { Command } from "@openrho/core/command"
import { Config } from "@openrho/core/config"
import { Credential } from "@openrho/core/credential"
import { Database } from "@openrho/core/database/database"
import { Environment } from "@openrho/core/environment/index"
import { FileAccess } from "@openrho/core/file-access"
import { Flag } from "@openrho/core/flag"
import { LayerNodePlatform } from "@openrho/util/effect/app-node-platform"
import { AppProcess } from "@openrho/util/process"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Bus } from "@openrho/core/bus"
import { FileSystem } from "@openrho/core/filesystem"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Guard } from "@openrho/core/guard"
import { Form } from "@openrho/core/form"
import { Generate } from "@openrho/core/generate"
import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { Identity } from "@openrho/core/identity"
import { Integration } from "@openrho/core/integration"
import { Job } from "@openrho/core/job"
import { KV } from "@openrho/core/kv"
import { Location } from "@openrho/core/location"
import { Machines } from "@openrho/core/machine/machines"
import { Mcp } from "@openrho/core/mcp/index"
import { Model } from "@openrho/core/model"
import { ModelsDev } from "@openrho/core/models-dev"
import { NoticeRules } from "@openrho/core/notice-rules"
import { Npm } from "@openrho/util/npm"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Provider } from "@openrho/core/provider"
import { PushList } from "@openrho/core/push/list"
import { QuestionList } from "@openrho/core/question-list"
import { PushSender } from "@openrho/core/push/sender"
import { Session } from "@openrho/core/session"
import { SessionInbox } from "@openrho/core/session/inbox"
import { SharedCache } from "@openrho/core/shared-cache"
import { InstructionEntry } from "@openrho/core/session/instruction-entry"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Permission } from "@openrho/core/permission"
import { Reference } from "@openrho/core/reference"
import { Room } from "@openrho/core/room"
import { Rpc } from "@openrho/core/rpc"
import { Skill } from "@openrho/core/skill"
import { SkillDiscovery } from "@openrho/core/skill/discovery"
import { Watcher } from "@openrho/core/filesystem/watcher"
import { Tool } from "@openrho/core/tool"
import { Vcs } from "@openrho/core/vcs"
import { VideoGeneration } from "@openrho/core/video-generation"
import { WebSearch } from "@openrho/core/websearch"
import { Worktree } from "@openrho/core/worktree"
import { WorktreeStrategies } from "@openrho/core/worktree/strategies"
import { Effect, Layer } from "effect"
import { tempLocationLayer } from "../fixture/location"
import { emptyMcpLayer } from "../fixture/mcp"
import { offlineModels } from "../fixture/models"

const npmLayer = Layer.succeed(
  Npm.Service,
  Npm.Service.of({
    add: (name) => Effect.succeed({ directory: "", name }),
    resolve: (name) => Effect.succeed({ directory: "", name }),
    check: () => Effect.succeed(false),
    update: (name) => Effect.succeed({ directory: "", name }),
    follows: () => Effect.succeed(false),
    reject: () => Effect.succeed(false),
    which: () => Effect.undefined,
  }),
)

const generateLayer = Layer.succeed(
  Generate.Service,
  Generate.Service.of({
    text: () => Effect.succeed(""),
    image: () => Effect.die("unused"),
    decisions: () => Effect.die("unused"),
    video: {
      start: () => Effect.die("unused"),
      status: () => Effect.die("unused"),
      result: () => Effect.die("unused"),
      cancel: () => Effect.die("unused"),
    },
  }),
)

const configLayer = Config.testLayer()

const permissionLayer = Layer.succeed(
  Permission.Service,
  Permission.Service.of({
    close: Effect.void,
    ask: (input) => Effect.succeed({ id: input.id ?? Permission.ID.create(), effect: "ask" }),
    assert: () => Effect.void,
    hold: () => Effect.void,
    free: () => Effect.succeed(true),
    assertNotDenied: () => Effect.void,
    allows: () => Effect.succeed(false),
    reply: () => Effect.void,
    get: () => Effect.succeed(undefined),
    forSession: () => Effect.succeed([]),
    list: () => Effect.succeed([]),
    nested: () => Effect.void,
  }),
)

export const makePluginTestLayer = (
  permission = permissionLayer,
  generate = generateLayer,
  replacements: LayerNode.Replacements = [],
) =>
  AppNodeBuilder.build(
    LayerNode.group([
      App.node,
      AppProcess.node,
      FileSystem.node,
      FSUtil.node,
      Location.node,
      Npm.node,
      Credential.node,
      Config.node,
      Flag.node,
      Database.node,
      Environment.node,
      FileAccess.node,
      Global.node,
      Guard.node,
      Bus.node,
      Form.node,
      QuestionList.node,
      Generate.node,
      LayerNodePlatform.httpClient,
      Plugin.node,
      Agent.node,
      Artifact.node,
      AISDK.node,
      Automation.node,
      BlobStore.node,
      Provider.node,
      Model.node,
      ModelsDev.node,
      Command.node,
      InstructionDiscovery.node,
      Identity.node,
      Integration.node,
      Job.node,
      KV.node,
      NoticeRules.node,
      Room.node,
      Machines.node,
      Mcp.node,
      SessionInbox.node,
      Session.node,
      SharedCache.node,
      InstructionEntry.node,
      PersistentPty.node,
      LocationServiceMap.node,
      Permission.node,
      PluginHooks.node,
      PushList.node,
      PushSender.node,
      Reference.node,
      Rpc.node,
      Skill.node,
      SkillDiscovery.node,
      Tool.node,
      Vcs.node,
      VideoGeneration.node,
      Watcher.node,
      WebSearch.node,
      Worktree.node,
      WorktreeStrategies.node,
    ]),
    [
      Location.node.replace(tempLocationLayer),
      Npm.node.replace(npmLayer),
      Config.node.replace(configLayer),
      Mcp.node.replace(emptyMcpLayer),
      Generate.node.replace(generate),
      Permission.node.replace(permission),
      offlineModels,
      ...replacements,
    ],
  ).pipe(Layer.provideMerge(configLayer))

export const PluginTestLayer = makePluginTestLayer()
