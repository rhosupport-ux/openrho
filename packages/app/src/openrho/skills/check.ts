import type { ExperimentalSkillLookOutput } from "@openrho/client/promise"

type Looked = ExperimentalSkillLookOutput["skills"]

type Check = NonNullable<Looked[number]["check"]>

/** One thing, with every file it stands in. */
export type Found = Check["finds"][number] & { readonly files: readonly string[] }

// What cannot be undone or is meant to stay unseen stands on top.
const ORDER = ["tells", "secret", "send", "hidden", "money", "wipe", "delete", "publish", "system", "rules", "server"]

const rank = (kind: string) => (ORDER.includes(kind) ? ORDER.indexOf(kind) : ORDER.length)

/** What the files of all these skills say, as one list: each thing once, with the files it stands in. */
export function together(skills: Looked) {
  const several = skills.length > 1
  const checks = skills.flatMap((skill) => (skill.check ? [{ check: skill.check, path: skill.path }] : []))

  const all = (pick: (check: Check) => readonly string[]) => [...new Set(checks.flatMap(({ check }) => pick(check)))]

  const files = (pick: (check: Check) => readonly string[]) =>
    checks.flatMap(({ check, path }) => pick(check).map((file) => (several && path ? `${path}/${file}` : file)))

  const finds = new Map<string, Found>()

  for (const { check, path } of checks)
    for (const item of check.finds) {
      const file = several && path ? `${path}/${item.file}` : item.file
      const known = finds.get(item.title)

      // The same sentence once, also when another skill or another file gives cause for it.
      if (!known) finds.set(item.title, { ...item, files: [file] })
      else if (!known.files.includes(file)) finds.set(item.title, { ...known, files: [...known.files, file] })
    }

  const reaches = all((check) => check.reaches)

  return {
    /** An older engine looks without reading the files. */
    whole: checks.length === skills.length,
    finds: [...finds.values()].toSorted((a, b) => rank(a.kind) - rank(b.kind)),
    programs: files((check) => check.programs),
    unread: files((check) => check.unread),
    reaches,
    links: all((check) => check.links).filter((host) => !reaches.includes(host)),
    blind: checks.some(({ check }) => check.blind),
  }
}
