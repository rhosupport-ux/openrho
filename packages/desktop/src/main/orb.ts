// `OpenRho --orb`: this program as Rho, the orb on the screen. One installer and one Electron: the orb is packages/orb,
// built into out/orb (script/build.ts). It starts the engine the app itself would start, with the app's settings.
import { NodeFileSystem, NodePath } from "@effect/platform-node"
import { app } from "electron"
import { Effect, Layer } from "effect"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { APP_ID } from "./constants"
import { DesktopCli } from "./service/desktop-cli"
import { serviceEnv } from "./service/service-launch"

const orb = path.join(app.getAppPath(), "out/orb")

// The same icons the app's own tray takes (extraResources in electron-builder.config.ts).
const icons = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "resources")

Object.assign(process.env, serviceEnv, {
  ORB_PAGES: path.join(orb, "page"),
  ORB_LOGIN: `${APP_ID}.orb`,
  ORB_ICON: path.join(icons, "icons", process.platform === "win32" ? "icon.ico" : "32x32.png"),
})

// Without an engine of its own the orb still opens and uses the one that is running.
const engine = await Effect.runPromise(
  DesktopCli.Service.use((service) => service.resolve).pipe(
    Effect.provide(DesktopCli.layer),
    Effect.provide(Layer.merge(NodeFileSystem.layer, NodePath.layer)),
  ),
).catch((error) => {
  console.error("no engine to start", error)
  return undefined
})

if (engine?.binary) Object.assign(process.env, { ORB_ENGINE: engine.binary, ORB_ENGINE_VERSION: engine.version })

// Built apart from the app, so it is loaded from where it lies and not bundled in.
await import(pathToFileURL(path.join(orb, "main.cjs")).href)
