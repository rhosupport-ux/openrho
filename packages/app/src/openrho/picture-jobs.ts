import type { JobInfo } from "@openrho/client/promise"

export type PictureJob = Extract<JobInfo, { kind: "image" }>

/** The file a finished picture job saved, read from the engine's own words for it. */
export function savedPicture(job: PictureJob) {
  if (job.status !== "completed") return

  return /Saved image: (.+) \([^\n]*\)\./.exec(job.output ?? "")?.[1]
}

/**
 * The pictures a chat shows in their place: those being made, and those made since the person's last message. A picture
 * that was not made leaves its place.
 */
export function picturesShown(jobs: readonly PictureJob[], lastAsked: number) {
  return jobs
    .filter((job) => job.status === "running" || (job.status === "completed" && job.time.started >= lastAsked))
    .toSorted((a, b) => a.time.started - b.time.started)
}
