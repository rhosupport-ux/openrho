import { expect, test } from "bun:test"
import { together } from "./check"

const skill = (path: string, title: string, file: string) => ({
  path,
  name: path,
  runs: false,
  check: {
    files: 1,
    programs: [],
    finds: [{ kind: "delete", say: "delete.folder", title, file }],
    reaches: [],
    links: [],
    unread: [],
  },
})

test("a sentence stands once, with every skill that gives cause for it", () => {
  const said = together([
    skill("a", "delete x", "run.sh"),
    skill("b", "delete x", "go.sh"),
    skill("c", "delete y", "c.sh"),
  ])
  expect(said.finds.map((item) => [item.title, item.files])).toEqual([
    ["delete x", ["a/run.sh", "b/go.sh"]],
    ["delete y", ["c/c.sh"]],
  ])
})
