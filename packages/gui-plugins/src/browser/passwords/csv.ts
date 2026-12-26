// A password file as Chrome, Edge, Firefox, Safari, Bitwarden, 1Password and KeePassXC save it: comma separated, with a
// first line that names the columns, in any order.
import { keepable, passwordSite } from "./store"

const COLUMNS = {
  address: ["url", "login_uri", "website", "web site", "login url"],
  username: ["username", "login_username", "user name", "login name", "login"],
  password: ["password", "login_password"],
}

/** A longer address is none a person signs in at, and the settings could not show it. */
const ADDRESS_MAX = 2_048

/** Each one is sealed by itself; more would keep the app busy for minutes. */
const ROWS_MAX = 10_000

export type Found = { readonly site: string; readonly path: string; readonly username: string; readonly password: string }

/** Undefined when the file is no password file. `skipped` counts the lines without a safe address or a password long enough to keep. */
export function readPasswords(text: string): { readonly found: readonly Found[]; readonly skipped: number } | undefined {
  const [head, ...rows] = parseRows(text.replace(/^\ufeff/, ""))
  const names = head?.map((name) => name.trim().toLowerCase()) ?? []
  const column = (known: readonly string[]) => known.map((name) => names.indexOf(name)).find((index) => index >= 0) ?? -1
  const [address, username, password] = [column(COLUMNS.address), column(COLUMNS.username), column(COLUMNS.password)]

  if (address < 0 || password < 0) return undefined

  const found = rows.slice(0, ROWS_MAX).flatMap((row) => {
    // Bitwarden writes several addresses into one field, separated by commas.
    const url = row[address]?.split(",")[0]?.trim() ?? ""
    const site = passwordSite(url)
    const secret = row[password] ?? ""

    return site && url.length <= ADDRESS_MAX && keepable(secret) && secret.length <= 1_024 ? [{ site, path: new URL(url).pathname, username: (row[username] ?? "").slice(0, 1_024), password: secret }] : []
  })

  return { found, skipped: rows.length - found.length }
}

/** RFC 4180: quoted fields may hold commas, line breaks and doubled quotes. Empty lines are no rows. */
function parseRows(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false

  const end = () => {
    row.push(field)
    field = ""

    if (row.length > 1 || row[0]) rows.push(row)
    row = []
  }

  for (let at = 0; at < text.length; at++) {
    const letter = text[at]

    if (quoted) {
      if (letter !== '"') field += letter
      else if (text[at + 1] === '"') field += text[at++]
      else quoted = false
    } else if (letter === '"' && !field) quoted = true
    else if (letter === ",") {
      row.push(field)
      field = ""
    } else if (letter === "\n") end()
    else if (letter !== "\r") field += letter
  }

  if (field || row.length) end()

  return rows
}
