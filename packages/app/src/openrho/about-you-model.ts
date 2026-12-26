import type { Fields, Profile } from "@openrho/schema/rho-profile"

export const steps = ["work", "view", "remember"] as const

export type Step = (typeof steps)[number]

export function missingSteps(profile: Profile | null) {
  const answers = profile?.answers.openrho

  if (answers?.completed) return []

  return steps.filter((step) => {
    if (step === "work") return !profile?.role || !answers?.work

    if (step === "view") return !profile?.view_mode

    return answers?.remember == null
  })
}

/** Whether there is an answer in it; one that only says "skipped" is nothing to take along to an account. */
export function answered(profile: Profile) {
  const answers = profile.answers.openrho

  return !!profile.role || !!profile.view_mode || answers?.work != null || answers?.remember != null
}

export function transferAnswers(account: Profile | null, device: Profile): Fields {
  const local = device.answers.openrho
  const saved = account?.answers.openrho
  let answers: NonNullable<Fields["answers"]> = {}
  let fields: Fields = {}

  if (saved?.work == null && local?.work != null) answers = { ...answers, work: local.work }

  if (saved?.remember == null && local?.remember != null) answers = { ...answers, remember: local.remember }

  if (!saved?.completed && local?.completed) answers = { ...answers, completed: true }

  if (!account?.role && device.role) {
    fields = { ...fields, role: device.role, role_other: device.role_other }
  }

  if (!account?.view_mode && device.view_mode) fields = { ...fields, view_mode: device.view_mode }

  if (Object.keys(answers).length) fields = { ...fields, answers }

  return fields
}

export function fieldsFor(profile: Profile | null): Fields {
  return {
    role: profile?.role ?? null,
    role_other: profile?.role_other ?? null,
    view_mode: profile?.view_mode ?? null,
    answers: {
      work: profile?.answers.openrho?.work ?? null,
      remember: profile?.answers.openrho?.remember ?? null,
    },
  }
}
