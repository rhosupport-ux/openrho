import fs from "fs"
import os from "os"
import path from "path"

const home = os.homedir()
const data = process.env.XDG_DATA_HOME || (home ? path.join(home, ".local", "share") : undefined)
const cache = process.env.XDG_CACHE_HOME || (home ? path.join(home, ".cache") : undefined)
const config = process.env.XDG_CONFIG_HOME || (home ? path.join(home, ".config") : undefined)
const state = process.env.XDG_STATE_HOME || (home ? path.join(home, ".local", "state") : undefined)

/** The XDG base directories that root openrho's global paths. */
export function roots(app: string) {
  return {
    data: path.join(data!, app),
    cache: path.join(cache!, app),
    config: path.join(config!, app),
    state: path.join(state!, app),
    tmp: temporary(app),
  }
}

// On Linux everyone signed in to the computer shares /tmp, and the folder there belongs to whoever came first. Nobody
// else can write into it, so the next person gets one of their own. macOS and Windows give each person their own tmp.
function temporary(app: string) {
  const shared = path.join(os.tmpdir(), app)
  const uid = process.getuid?.()
  if (uid === undefined) return shared
  const mine = (folder: string) => {
    const found = fs.lstatSync(folder, { throwIfNoEntry: false })
    return found === undefined || found.uid === uid
  }
  if (mine(shared)) return shared
  const own = `${shared}-${uid}`
  // Anybody can take that name as well.
  return mine(own) ? own : fs.mkdtempSync(`${own}-`)
}
