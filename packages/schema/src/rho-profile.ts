import { Schema } from "effect"

export const roles = {
  developer: "Developer",
  student: "Student",
  educator: "Teacher or researcher",
  maker: "Maker or hobbyist",
  designer: "Designer or artist",
  game_maker: "Game maker",
  business_owner: "Business owner",
  creator: "Creator",
  other: "Something else",
} as const

export const work = {
  web: "Websites", apps: "Apps", games: "Games", data: "Data", ai: "AI", scripts: "Scripts", no_code: "I don’t code",
} as const

export const Role = Schema.Literals(["developer", "student", "educator", "maker", "designer", "game_maker", "business_owner", "creator", "other"])
export const Work = Schema.Literals(["web", "apps", "games", "data", "ai", "scripts", "no_code"])
export const View = Schema.Literals(["builder", "results"])
const Other = Schema.String.check(Schema.isMaxLength(80), Schema.isPattern(/^[^\p{Cc}\p{Cf}]*$/u))
const Answers = Schema.Struct({
  work: Schema.optional(Schema.NullOr(Work)),
  remember: Schema.optional(Schema.NullOr(Schema.Boolean)),
  completed: Schema.optional(Schema.Boolean),
})
export const Fields = Schema.Struct({
  role: Schema.optional(Schema.NullOr(Role)),
  role_other: Schema.optional(Schema.NullOr(Other)),
  view_mode: Schema.optional(Schema.NullOr(View)),
  answers: Schema.optional(Answers),
})
export type Fields = typeof Fields.Type
export const Profile = Schema.Struct({
  role: Schema.NullOr(Role),
  role_other: Schema.NullOr(Other),
  view_mode: Schema.NullOr(View),
  answers: Schema.Struct({ openrho: Schema.optional(Answers) }),
  asked_by_app: Schema.String,
  answered_at: Schema.String,
  revision: Schema.String,
})
export type Profile = typeof Profile.Type
