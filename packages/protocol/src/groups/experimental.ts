import { ArtifactEndpoints } from "./artifact.js"
import { BlobEndpoints } from "./blob.js"
import { BrowserTunnelEndpoint } from "./experimental/browser-tunnel.js"
import { AutomationEndpoints } from "./automation.js"
import { EnvSecretEndpoints } from "./env-secret.js"
import { HarnessEndpoints } from "./harness.js"
import { JobEndpoints } from "./job.js"
import { MachineEndpoints } from "./machine.js"
import { SpaceEndpoints } from "./space.js"
import { MediaGetEndpoint } from "./media.js"
import { PersistentPtyGroup } from "./persistent-pty.js"
import { PushEndpoints } from "./push.js"
import { TerminalsEndpoints } from "./terminals.js"
import { MemoryDiskEndpoints } from "./memory-disk.js"

/** `server.experimental`: routes under /api/experimental, without compatibility guarantees. */
export const ExperimentalGroup = PersistentPtyGroup.add(
  MediaGetEndpoint,
  ...BlobEndpoints,
  BrowserTunnelEndpoint,
  ...AutomationEndpoints,
  ...ArtifactEndpoints,
  ...EnvSecretEndpoints,
  ...HarnessEndpoints,
  ...JobEndpoints,
  ...MachineEndpoints,
  ...PushEndpoints,
  ...SpaceEndpoints,
  ...MemoryDiskEndpoints,
  ...TerminalsEndpoints,
)
