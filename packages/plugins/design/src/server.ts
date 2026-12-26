import type { Plugin, Skill } from "@openrho/plugin"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

/** Adds the skills in this package to the ones the person has. One of their own with the same name stays theirs. */
export default {
  id: "design",
  async setup(ctx) {
    // Written by build.ts from the headers in skills/, with the app's own reader.
    const list: Skill.Info[] = JSON.parse(await readFile(new URL("skills.json", import.meta.url), "utf8"))
    const found = list.map((skill) => ({
      ...skill,
      path: fileURLToPath(new URL(`skills/${skill.id}/SKILL.md`, import.meta.url)) as Skill.Info["path"],
    }))
    await ctx.skill.transform((editor) => {
      for (const skill of found) if (!editor.get(skill.id)) editor.add(skill)
    })
  },
} satisfies Plugin.Plugin
