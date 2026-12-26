export * as GuardReading from "./reading.js"

import { ShellScan } from "../shell/scan.js"
import { GuardWords } from "./words.js"

// Programs that only show. Whoever is not here changes something.
const SHOW = new Set(
  "ls dir ll cat bat head tail less more wc stat file find fd grep egrep fgrep rg ag tree du df free uptime who w whoami id groups hostname uname date cal ps pgrep top htop vmstat iostat lsof ss netstat ip ifconfig ping dig nslookup host traceroute echo printf true false test [ [[ cd pwd which whereis type command sort uniq cut tr column nl tac rev paste join comm diff cmp md5sum sha1sum sha256sum cksum jq yq xxd od hexdump strings basename dirname realpath readlink seq sleep lscpu lsblk lsmod lspci lsusb dmesg last lastlog getent locale nproc arch sw_vers journalctl zcat zgrep man help history get-childitem gci get-content gc get-item get-process get-service get-location select-string select-object where-object sort-object measure-object format-table format-list test-path resolve-path write-output write-host get-date get-command compare-object convertto-json convertfrom-json out-string findstr where systeminfo tasklist ipconfig ver read wait return break continue export local declare unset set shift exit : done".split(
    " ",
  ),
)
const GREP =
  /^-[abcEFGHhIiLlnoPqsvwxyZz]*(?:[ABCme]\S*)?$|^--(?:include|exclude|color|colour|context|after-context|before-context|max-count|line-number|ignore-case|count)(?:=.*)?$/
const NONE = /^$^/
/**
 * On another computer only these, each with the flags it may have there: what is not written here is refused. A program
 * that reads can still be told to write a file or to start another one, and it is always a flag that says so.
 */
const FAR: Record<string, RegExp> = {
  ls: /^-[A-Za-z1]+$|^--(?:all|almost-all|human-readable|color|sort|time-style|recursive|reverse|size|full-time)(?:=[\w+-]+)?$/,
  cat: /^-[AbeEnstTuv]+$/,
  head: /^-(?:\d+|[nc]\d*|q|v)$|^--(?:lines|bytes)=\d+$/,
  tail: /^-(?:\d+|[nc]\+?\d*|[fF]|q|v)$|^--(?:lines|bytes|follow)(?:=\w+)?$/,
  wc: /^-[clmwL]+$/,
  stat: /^-[cfLt]$|^--(?:format|printf)=/,
  file: /^-[bhiL]+$/,
  find: /^-(?:name|iname|path|ipath|type|size|mtime|mmin|ctime|cmin|atime|amin|maxdepth|mindepth|newer|user|group|perm|empty|print|print0|ls|not|o|a|prune|xdev|mount|follow|regex|iregex|L|H|P)$/,
  // Not through whole folders: that shows the keys lying in them.
  grep: GREP,
  egrep: GREP,
  fgrep: GREP,
  zcat: NONE,
  du: /^-[achkmsxLd\d]+$|^--(?:max-depth|human-readable|summarize|total|apparent-size)(?:=\d+)?$/,
  df: /^-[ahHiklmPTx]+$|^--(?:human-readable|total|output)(?:=[\w,]+)?$/,
  free: /^-[bkmghtwl]+$/,
  uptime: /^-[ps]$/,
  who: /^-[abdHlmpqrstTu]+$/,
  w: /^-[hsfiou]+$/,
  whoami: NONE,
  id: /^-[Ggnuz]+$/,
  groups: NONE,
  hostname: /^-[fiIsAd]$/,
  uname: /^-[amnoprsv]+$/,
  date: /^-[uR]$|^--utc$/,
  ps: /^-[AaefFjlLmMNTHwxcyZ]+$|^-[opuCgGtU]\S*$|^--(?:sort|forest|no-headers|pid|ppid|user|cols|width)(?:=.*)?$/,
  pgrep: /^-[acflnouxP]+$/,
  vmstat: /^-[adfmnswtS]+$/,
  iostat: /^-[cdhkmNtxyz]+$/,
  lsof: /^-(?:[abhilnNOPRtTuUVX\d]+|[ipuc]\S*|s\S*)$/,
  ss: /^-[aelmnoprstuwx460H]+$/,
  netstat: /^-[aeglnoprstuvW46i]+$/,
  ip: /^-(?:br|brief|c|color|[46dhos]|details|json|j|p|pretty)$/,
  echo: /^-[neE]+$/,
  pwd: /^-[LP]$/,
  which: /^-a$/,
  whereis: /^-[bms]$/,
  sort: /^-[bdfghiMnrRsuVz]+$|^-[kt]\S*$/,
  uniq: /^-[cdDiu]+$/,
  cut: /^-[bcdfsn]\S*$|^--(?:output-delimiter|complement|fields|delimiter|characters)(?:=.*)?$/,
  diff: /^-[abBiEqrNsuUwyt\d]+$|^--(?:brief|unified|side-by-side|color|recursive)(?:=\w+)?$/,
  cmp: /^-[bls]+$/,
  md5sum: /^-c$/,
  sha1sum: /^-c$/,
  sha256sum: /^-c$/,
  basename: /^-[az]$/,
  dirname: NONE,
  realpath: /^-[emsPL]$/,
  readlink: /^-[efmn]$/,
  lscpu: /^-[aeJpx]+$/,
  lsblk: /^-[abdfJlmnoOPprtS]+$/,
  dmesg: /^-[HTtkuxLlw]+$/,
  last: /^-(?:\d+|[adFinRwx]+)$/,
  journalctl:
    /^-(?:[aefklmnopqrtuxbgSU]\S*)$|^--(?:since|until|unit|no-pager|lines|output|follow|reverse|priority|boot|grep|identifier|user|system|user-unit|list-boots|disk-usage|utc)(?:=.*)?$/,
  nproc: /^--all$/,
  git: /^(?:-\d+|-[npsbvaruwC]|-vv|-u(?:no|normal|all)|--(?:oneline|stat|short|branch|porcelain|name-only|name-status|cached|staged|all|graph|decorate|abbrev-ref|show-toplevel|no-pager|since|until|author|grep|pretty|format|no-color|max-count|verbose|show-current|abbrev-commit|numstat|shortstat|merges|no-merges|first-parent|follow|tags|always|dirty)(?:=.*)?)$/,
  docker:
    /^(?:-[afnqstl]+|--(?:all|tail|since|until|follow|timestamps|format|filter|no-trunc|no-stream|quiet|size|last|latest|type)(?:=.*)?)$/,
  kubectl:
    /^(?:-(?:[nAowlfcp]\S*)|--(?:namespace|all-namespaces|output|watch|selector|follow|container|previous|tail|since|show-labels|sort-by|field-selector|no-headers|containers)(?:=.*)?)$/,
  systemctl:
    /^(?:-[alnpt]\S*|--(?:no-pager|all|full|type|state|lines|user|system|failed|property|value|plain|no-legend)(?:=.*)?)$/,
  pm2: /^--(?:lines|nostream|raw|json|timestamp)(?:=.*)?$/,
}
const FAR_VERBS: Record<string, RegExp> = {
  git: /^(?:status|log|diff|show|branch|rev-parse|rev-list|ls-files|remote|describe|blame|shortlog)$/,
  docker: /^(?:ps|logs|images|stats|top|version|info|port|diff|history)$/,
  kubectl: /^(?:get|describe|logs|top|version|cluster-info|api-resources)$/,
  systemctl: /^(?:status|list-units|list-unit-files|list-timers|is-active|is-enabled|is-failed)$/,
  pm2: /^(?:ls|list|status|logs|describe|show|info|jlist)$/,
}

const VERBS: Record<string, RegExp> = {
  git: /^(?:status|log|diff|show|blame|branch|remote|rev-parse|rev-list|ls-files|ls-tree|ls-remote|describe|shortlog|grep|cat-file|show-ref|merge-base|name-rev|reflog|stash list|tag|worktree list|config --get|config --list|config -l|version|check-ignore|for-each-ref|count-objects|whatchanged|range-diff|diff-tree)\b/,
  docker:
    /^(?:ps|logs|inspect|images|stats|top|version|info|port|diff|history|image ls|image inspect|container ls|container inspect|volume ls|volume inspect|network ls|network inspect|compose ps|compose logs|compose config|compose ls|compose images|compose top|context ls|system df|search)\b/,
  kubectl:
    /^(?:get|describe|logs|top|explain|version|cluster-info|api-resources|config view|config get-contexts|config current-context|auth can-i|diff|rollout status|rollout history)\b/,
  systemctl: /^(?:status|show|cat|list-\S+|is-\S+|--version|--failed|get-default|help)(?:\s|$)/,
  npm: /^(?:ls|list|view|info|outdated|search|root|prefix|config get|config list|audit$|--version|-v|help|ping|whoami|fund|explain|why)\b/,
  pm2: /^(?:ls|list|status|logs|describe|show|info|monit|jlist)\b/,
  gh: /^(?:pr (?:list|view|status|diff|checks)|issue (?:list|view|status)|repo (?:list|view)|run (?:list|view|watch)|release (?:list|view)|workflow (?:list|view)|auth status|search|status|browse)\b/,
  tmux: /^(?:ls|list-\S+|capture-pane|display-message|has-session)\b/,
}
const SAME: Record<string, string> = {
  podman: "docker",
  helm: "",
  oc: "kubectl",
  pnpm: "npm",
  yarn: "npm",
  bun: "npm",
  service: "",
}

// Flags that write a file or run another program, whoever they belong to.
const WRITES =
  /^--?(?:output|out|output-file|pre|pager|exec|exec-batch|ext-diff|textconv|open-files-in-pager|cursor-file|in-place|inplace|compress-program|compile|to-command|files0-from|kill|batch|preprocessor)(?:=|$)/i

/**
 * What a person allows with "Look only" on another computer: one plain command from the list of those that only show.
 * Everything else is refused, also what might be harmless: a pipe, `;`, `&&`, `$( )`, a redirect, sudo, any shell.
 */
export function elsewhere(text: string) {
  if (!/^[\w\s./:=@,+%"'*?~^[\]-]+$/.test(text) || text.includes("\n")) return false
  const [words, ...more] = GuardWords.split(text)
  if (!words || more.length > 0) return false
  const name = words[0] === "podman" ? "docker" : words[0]
  const flags = Object.hasOwn(FAR, name) ? FAR[name] : undefined
  if (!flags) return false
  // `ps auxe` shows what programs were started with, their keys too.
  if (name === "ps" && /^[a-z]*e/i.test(words[1] ?? "")) return false
  if (/\bsecrets?\b/i.test(text) && name === "kubectl") return false
  // `git -C folder status` names a folder first.
  const args = name === "git" && words[1] === "-C" ? words.slice(3) : words.slice(1)
  if (Object.hasOwn(FAR_VERBS, name) && !FAR_VERBS[name].test(args.find((arg) => !/^--no-pager$/.test(arg)) ?? ""))
    return false
  if (
    !args.every(
      (arg, index) => !arg.startsWith("-") || /^-?\d+$/.test(arg) || flags.test(arg) || (index > 0 && arg === "-"),
    )
  )
    return false
  return command(words, text)
}

/** The whole line only shows something. */
export function line(text: string, dialect: "bash" | "zsh" | "posix" = "bash") {
  const scanned = ShellScan.scan(text, dialect)
  if (scanned.kind === "opaque") return false
  return scanned.commands.length > 0 && scanned.commands.every((item) => command(item.words, item.resource))
}

export function command(words: readonly string[], text: string): boolean {
  if (GuardWords.writes(text).length > 0) return false
  const start = words.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word))
  if (start < 0) return true
  // A setting given along can name a program to run: GIT_EXTERNAL_DIFF, PAGER, LD_PRELOAD.
  if (
    words
      .slice(0, start)
      .some((word) => /^(?:GIT_|LD_|DYLD_|PAGER|EDITOR|BASH_|ENV=|NODE_OPTIONS|PYTHON|PERL)/.test(word))
  )
    return false
  const args = words.slice(start + 1)
  const name = (words[start].split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "")
  const rest = args.join(" ")
  if (args.some((arg) => WRITES.test(arg))) return false
  const inner = (items: readonly string[]) => items.length > 0 && command(items, items.join(" "))
  if (name === "sudo" || name === "doas") {
    const from = args.findIndex((arg, index) => !arg.startsWith("-") && !/^-[ug]$/.test(args[index - 1] ?? ""))
    return from >= 0 && inner(args.slice(from))
  }
  if (["time", "nohup", "nice", "command", "builtin", "watch"].includes(name))
    return name === "command" && /^-[vV]/.test(rest) ? true : inner(args.filter((arg) => !arg.startsWith("-")))
  if (name === "timeout") return inner(args.filter((arg) => !arg.startsWith("-")).slice(1))
  if (name === "xargs") return inner(args.filter((arg) => !arg.startsWith("-") && !/^\d+$/.test(arg)))
  if (["bash", "sh", "zsh", "dash"].includes(name)) {
    const flag = args.findIndex((arg) => /^-[a-z]*c$/.test(arg))
    return flag >= 0 && line(args[flag + 1] ?? "")
  }
  if (name === "sed")
    return !args.some((arg) => /^-[a-zA-Z]*i|^--in-place/.test(arg)) && !/(?:^|[;{}\d$/])\s*[wWe]\s+\S/.test(rest)
  if (name === "awk" || name === "gawk" || name === "mawk")
    return !/system\s*\(|\|\s*(?:getline|&)|print[^}]*(?:>|\|)|-i\s*inplace/.test(rest)
  if (name === "curl")
    return (
      !args.some((arg) =>
        /^-(?:[A-Za-z]*[dFTXoOK]|-data|-form|-upload|-request|-output|-remote-name|-json|-config)/.test(arg),
      ) || /^-(?:s|S|L|f|I|i|v|k|sS|fsS|fsSL|sSL|sI)+$/.test(args.filter((arg) => arg.startsWith("-")).join(""))
    )
  if (name === "crontab") return args.length > 0 && args.every((arg) => arg === "-l")
  if (name === "nginx" || name === "apachectl" || name === "caddy") return /^-[tTvV]+$|^validate|^version/.test(rest)
  if (
    name === "python" ||
    name === "python3" ||
    name === "node" ||
    name === "php" ||
    name === "ruby" ||
    name === "go" ||
    name === "java"
  )
    return /^(?:--version|-V|-v|version|-version)$/.test(rest)
  const table = SAME[name] ?? name
  if (VERBS[table]) {
    const plain =
      args[0]?.startsWith("-") && table !== "systemctl" && table !== "npm" ? args.slice(args[0] === "-C" ? 2 : 1) : args
    if (
      !VERBS[table].test(
        plain.filter((arg, index) => index === 0 || !arg.startsWith("-") || /^config/.test(plain[0] ?? "")).join(" "),
      )
    )
      return false
    if (table === "git" && plain.some((arg) => /^--(?:open|ext-|outp|textc)/.test(arg) || /^-[A-Za-z]*O/.test(arg)))
      return false
    if (table === "git")
      return !(
        /^(?:branch|tag|remote|reflog)$/.test(plain[0] ?? "") &&
        plain
          .slice(1)
          .some(
            (arg) =>
              !/^(?:-[avrl]+|-vv|--(?:list|all|remotes|verbose|show-current|contains|merged|no-merged|sort=\S*|format=\S*|points-at)|show|get-url|origin|upstream|HEAD)$/.test(
                arg,
              ),
          )
      )
    return true
  }
  if (!SHOW.has(name)) return false
  if (name === "uniq" || name === "xxd")
    return args.filter((arg) => !arg.startsWith("-")).length < 2 && !args.includes("-r")
  if (name === "ss") return !args.some((arg) => /^-[A-Za-z]*K/.test(arg))
  if (name === "yq") return !args.some((arg) => /^-[a-z]*i/.test(arg))
  if (name === "tree" || name === "rg" || name === "ag" || name === "bat")
    return !args.some((arg) => /^-(?:o|P)$/.test(arg))
  if (name === "file") return !args.includes("-C")
  if (name === "find" || name === "fd")
    return !args.some((arg) => /^-(?:delete|exec|execdir|ok|okdir|fprint\w*|fls|x|X)$/.test(arg))
  if (name === "ifconfig") return args.filter((arg) => !arg.startsWith("-")).length < 2
  if (name === "ip")
    return /^(?:-\w+ )*(?:a|addr|address|l|link|r|route|n|neigh|rule|maddr)?(?: (?:show|list|ls|get)\b.*)?$/.test(rest)
  if (name === "journalctl") return !/--(?:vacuum|rotate|flush|sync|relinquish)/.test(rest)
  if (name === "sort") return !args.some((arg) => /^-[a-z]*o|^--output/.test(arg))
  if (name === "date")
    return args.every(
      (arg, index) =>
        /^(?:\+|-(?:u|R|I\w*|d|r)$|--(?:utc|rfc|iso|date=))/.test(arg) || /^(?:-d|-r)$/.test(args[index - 1] ?? ""),
    )
  if (name === "hostname") return args.every((arg) => arg.startsWith("-"))
  if (name === "dmesg") return !args.some((arg) => /^-[A-Za-z]*[cCDEn]/.test(arg))
  if (name === "history") return !args.includes("-c")
  return true
}
