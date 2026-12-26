import { Option, Schema } from "effect"

declare const OPENRHO_VERSION: string
declare const OPENRHO_CHANNEL: string
declare const OPENRHO_ARTIFACT: string
declare const OPENRHO_RELEASE_HIGHLIGHTS: string
declare const OPENRHO_RELEASE_FEED: boolean

const version = typeof OPENRHO_VERSION === "string" ? OPENRHO_VERSION : "local"
const channel = typeof OPENRHO_CHANNEL === "string" ? OPENRHO_CHANNEL : "local"
const artifact = typeof OPENRHO_ARTIFACT === "string" ? OPENRHO_ARTIFACT : "cli"
// rho: false in rho builds until rho publishes its own releases; source runs and tests keep the feed.
const releaseFeed = typeof OPENRHO_RELEASE_FEED === "boolean" ? OPENRHO_RELEASE_FEED : true
// Stable release builds embed the release notes' Highlights; every other build has none.
const highlights =
  typeof OPENRHO_RELEASE_HIGHLIGHTS === "string"
    ? Option.getOrElse(
        Schema.decodeUnknownOption(
          Schema.fromJsonString(Schema.Array(Schema.Struct({ title: Schema.String, body: Schema.String }))),
        )(OPENRHO_RELEASE_HIGHLIGHTS),
        () => [],
      )
    : []

export {
  version as OPENRHO_VERSION,
  channel as OPENRHO_CHANNEL,
  artifact as OPENRHO_ARTIFACT,
  highlights as OPENRHO_HIGHLIGHTS,
  releaseFeed as OPENRHO_RELEASE_FEED,
}
export const OPENRHO_LOCAL = channel === "local"
