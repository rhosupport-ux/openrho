import { currentSpecifier, earlierSpecifier } from "./legacy-name.js"
import { loadRuntimeModules, resolveHostPackageRoots, type RuntimeModuleLoader } from "./runtime-modules.js"

/** The scope our packages are published under. */
const SCOPE = "@openrho/"

const foreignPkgSuffix = String.raw`(?:node_modules[/\\](@openrho[/\\]plugin|effect)|(@openrho[/\\]plugin|effect)@[^/\\]+@@@\d+)`
const foreignPkgPattern = new RegExp(String.raw`^(.*[/\\]${foreignPkgSuffix})[/\\](.+)$`)

let installed: Readonly<Record<string, RuntimeModuleLoader>> | undefined

export function provides(specifier: string) {
  return installed !== undefined && Object.hasOwn(installed, currentSpecifier(specifier, SCOPE))
}

export function ensurePluginRuntime() {
  if (typeof Bun === "undefined") return {}
  if (installed) return installed
  const modules = loadRuntimeModules()
  installed = modules
  Bun.plugin({
    name: "openrho-plugin-runtime",
    setup(build) {
      const names = Object.entries(modules).flatMap(([specifier, load]) =>
        [specifier, earlierSpecifier(specifier, SCOPE)].flatMap((name) => (name ? [{ name, load }] : [])),
      )

      for (const { name, load } of names) {
        build.module(name, () => {
          const exports = load()
          return exports instanceof Promise
            ? exports.then((value) => ({ exports: value, loader: "object" as const }))
            : { exports, loader: "object" as const }
        })
      }
      build.onLoad({ filter: createForeignPackageFilter() }, (args) => {
        const match = args.path.match(foreignPkgPattern)
        const target = match ? `${match[2] ?? match[3]}/${match[4]}`.replaceAll("\\", "/") : args.path
        throw new Error(
          `Cannot load "${target}" from plugin node_modules: "${target}" is not provided by OpenRho; plugins must use the host's "effect" and "@openrho/plugin" modules.`,
        )
      })
    },
  })
  return modules
}

export function createForeignPackageFilter(rootsInput: Iterable<string> = resolveHostPackageRoots()) {
  const suffix = String.raw`[/\\]${foreignPkgSuffix}[/\\].*\.[cm]?[jt]sx?(?:[?#].*)?$`
  const roots = [...new Set(rootsInput)]
  if (roots.length === 0) return new RegExp(suffix)
  const escaped = roots
    .map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/(?:\\\/|\\\\|\/)+/g, "[/\\\\]"))
    .join("|")
  return new RegExp(`^(?!(?:${escaped})[/\\\\]).*${suffix}`)
}
