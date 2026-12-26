# skill

## GET /api/skill

Retrieve currently registered skills, each with whether it is on here.

Returns: `{ location: Location.PublicRef; data: Skill.Info[] }`

## Types

- `Agent.Voice`: `string | { engine: string; name: string }`
- `Location.PublicRef`: `{ directory: string }`
- `Skill.Info`: `{ id: string; name: string; description?: string; autoinvoke?: boolean; voice?: Agent.Voice; signals?: Skill.Signals; on?: boolean; own?: boolean; from?: string; changed?: number; path: string; content: string }`
- `Skill.Signals`: `{ category: "look" | "style" | "part" | "craft" | "check" | "kind" | "job"; triggers: string[]; subjects: string[]; requires: string[] }`
