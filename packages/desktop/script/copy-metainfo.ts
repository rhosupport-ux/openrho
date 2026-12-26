import { resolveChannel } from "./utils"

const arg = process.argv[2]

const channel = arg === "dev" || arg === "beta" || arg === "prod" ? arg : resolveChannel()

const appId = channel === "prod" ? "ai.rhobear.openrho" : `ai.rhobear.openrho.${channel}`

const productName = channel === "prod" ? "OpenRho" : `OpenRho ${channel.charAt(0).toUpperCase() + channel.slice(1)}`

const summary = `Works with you on your computer${channel !== "prod" ? ` (${channel})` : ""}`

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${appId}</id>

  <metadata_license>CC0-1.0</metadata_license>
  <project_license>MIT</project_license>

  <name>${productName}</name>
  <summary>${summary}</summary>

  <developer id="ai.rhobear">
    <name>Sun Sponge, LLC</name>
  </developer>

  <description>
    <p>
      OpenRho is RHOBEAR's agent that helps you write and run code with any AI model. Built on OpenCode by Anomaly Innovations, Inc., under the MIT License.
    </p>
  </description>

  <launchable type="desktop-id">${appId}.desktop</launchable>

  <content_rating type="oars-1.1" />

  <url type="homepage">https://rhobear.ai</url>
</component>
`

await Bun.write(`resources/${appId}.metainfo.xml`, xml)

console.log(`Generated metainfo for ${channel} at resources/${appId}.metainfo.xml`)
