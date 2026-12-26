export * as ComputersRoute from "./computers-route"

import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { Provider } from "@openrho/core/provider"
import {
  computerAllowed,
  computerID,
  computerMakers,
  computerPath,
  type ComputerCall,
} from "@openrho/core/rho/computers"
import { AbsolutePath } from "@openrho/core/schema"
import { Global } from "@openrho/util/global"
import { Context, Effect, Option } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { ServerAuth } from "./auth"
import { ContentHeaders } from "./content-headers"
import { Panels } from "./handlers/rhobear"
import { authorizedRequest, pairedRequest, unauthorizedResponse } from "./middleware/authorization"

const DOOR = "/api/experimental/rhobear/computers"

/**
 * The door to the account's other computers: any request under `/computers/<id>/c/<path>` is passed to the cloud's
 * machine route with the account session, and the answer comes back as it is. The list itself is the typed route in
 * handlers/rhobear.ts; this raw route exists because it answers any method and any path, which an HttpApi endpoint
 * cannot. It is not on the relay's list, so a phone cannot hop from computer to computer through it.
 */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const panels = yield* Panels
    const global = yield* Global.Service
    const locations = yield* LocationServiceMap.Service
    yield* router.add("*", `${DOOR}/:computerID/c/*`, (request) => serve(request, { auth, panels, global, locations }))
  }),
)

/**
 * What comes from another computer is served from this engine's own address. These go on every answer here, not only on
 * a file's: the cloud drops them on the way, and an older or a dishonest computer sends none. The window reads answers
 * with fetch, which none of them changes; opened as a page, one is a download that cannot run.
 */
const WALLS = {
  "content-disposition": ContentHeaders.disposition(""),
  "content-security-policy": ContentHeaders.CONTENT_SECURITY_POLICY,
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
}

type Deps = {
  auth: ServerAuth.Info
  panels: Context.Service.Shape<typeof Panels>
  global: Global.Interface
  locations: LocationServiceMap.Interface
}

function serve(request: HttpServerRequest.HttpServerRequest, deps: Deps) {
  return Effect.gen(function* () {
    // A server started without a password lets any local caller in, so it shows none of the account. With one, this
    // route is not behind the typed routes' Authorization middleware and checks the same credentials here.
    if (!ServerAuth.required(deps.auth))
      return HttpServerResponse.jsonUnsafe(
        { _tag: "ForbiddenError", message: "The RHOBEAR account needs the server to be started with a password" },
        { status: 403 },
      )
    if (!(yield* authorizedRequest(request, deps.auth))) return unauthorizedResponse(request)
    // A phone or browser paired with this computer was let in to this one, not to the account's others.
    if (yield* pairedRequest(request, deps.auth))
      return HttpServerResponse.jsonUnsafe(
        { _tag: "ForbiddenError", message: "Open the other computer from this one, or pair with it" },
        { status: 403 },
      )

    const door = computerPath(request.url)
    if (!door) return machineScope()
    // The one path answered here: the window needs a provider list, and `/api/provider` is not on the relay's list.
    const provider = request.method === "GET" && door.pathname === "/api/provider"
    if (provider ? !computerID(door.id) : !computerAllowed(request.method, door.id, door.pathname))
      return machineScope()

    const web = yield* HttpServerRequest.toWeb(request).pipe(Effect.orElseSucceed(() => undefined))
    if (!web) return HttpServerResponse.jsonUnsafe({ error: "invalid_request" }, { status: 400 })

    const call: ComputerCall = {
      id: door.id,
      method: request.method,
      path: `${door.pathname}${door.search}`,
      headers: web.headers,
      body: web.body,
      signal: web.signal,
    }

    if (provider) {
      const models = yield* ask(deps.panels, { ...call, path: `/api/model${door.search}` })
      if (models === null) return signedOut()
      if (!models.ok) return handedOn(models)
      const body = yield* Effect.tryPromise({
        try: () => models.json(),
        catch: () => undefined,
      }).pipe(Effect.orElseSucceed(() => undefined))
      // The names this engine knows come from its own loaded configuration, never from the other computer's location
      // query. A location that is not loaded yet leaves the ids: this door never boots one just to name a row.
      const loaded = yield* deps.locations
        .contextEffectOption(Location.Ref.make({ directory: AbsolutePath.make(deps.global.config) }))
        .pipe(Effect.orElseSucceed(() => Option.none()))
      const names = Option.isSome(loaded)
        ? new Map<string, string>(
            (yield* Context.get(loaded.value, Provider.Service).available()).map((row) => [row.id, row.name]),
          )
        : new Map<string, string>()
      const makers = yield* Effect.try({
        try: () => computerMakers(body, (id) => names.get(id)),
        catch: () => undefined,
      }).pipe(Effect.orElseSucceed(() => undefined))
      return makers ? HttpServerResponse.jsonUnsafe(makers) : badAnswer()
    }

    const answer = yield* ask(deps.panels, call)
    return answer === null ? signedOut() : handedOn(answer)
  })
}

/** Core's answer, or a refusal: a cloud that does not answer is a bad gateway, and a gone window is not answered. */
function ask(panels: Context.Service.Shape<typeof Panels>, call: ComputerCall) {
  return Effect.tryPromise({
    try: () => panels.computer(call),
    catch: (error) => error,
  }).pipe(Effect.catch(() => Effect.succeed(failed(call))))
}

function failed(call: ComputerCall) {
  if (call.signal.aborted) return new Response(null, { status: 499 })
  return new Response(JSON.stringify({ error: "machine_unreachable" }), {
    status: 502,
    headers: { "content-type": "application/json" },
  })
}

const handedOn = (answer: Response) => HttpServerResponse.fromWeb(answer).pipe(HttpServerResponse.setHeaders(WALLS))
const machineScope = () => HttpServerResponse.jsonUnsafe({ error: "machine_scope" }, { status: 403 })
const signedOut = () => HttpServerResponse.jsonUnsafe({ error: "signed_out" }, { status: 401 })
const badAnswer = () => HttpServerResponse.jsonUnsafe({ error: "machine_answer" }, { status: 502 })
