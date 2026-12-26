import type { FileSystem } from "@openrho/core/filesystem"
import { Bus } from "@openrho/core/bus"
import { Image } from "@openrho/core/image"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { makeLocationServiceMap } from "./location-service-map"
import type { LocationServices } from "@openrho/core/location-services"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Skill } from "@openrho/core/skill"
import type { Location } from "@openrho/schema/location"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Effect, Layer } from "effect"

// Plain-prompt unit fixtures use virtual directories.
export const promptLocationNode = makeGlobalNode({
  service: LocationServiceMap.Service,
  layer: Layer.effect(
    LocationServiceMap.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      return yield* makeLocationServiceMap(
        (_ref: Location.Ref) =>
          LayerNode.compile(LayerNode.group([PluginHooks.node, Image.node, Skill.node, Plugin.node]), {
            replacements: [
              Bus.node.replace(Layer.succeed(Bus.Service, bus)),
              Plugin.node.replace(Layer.mock(Plugin.Service, { awaitActivation: Effect.void })),
            ],
          }) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>,
      )
    }),
  ),
  deps: [Bus.node],
})
