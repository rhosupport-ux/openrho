// `debug paths db` with a relative `OPENRHO_DB`, which resolves against the data directory.
import { defineCli } from "../../cli/run"

export default defineCli({
  args: ["debug", "paths", "db"],
  env: { OPENRHO_DB: "../custom/./my.db" },
})
