import { GitHub } from "@openrho/schema/github"
import { PullRequest } from "@openrho/schema/pull-request"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ForbiddenError, InvalidRequestError } from "../errors.js"

const about = (name: string, summary: string, description: string) =>
  OpenApi.annotations({
    identifier: `experimental.github.${name}`,
    summary,
    description: `${description} Experimental: may change without compatibility guarantees.`,
    transform: (operation) => ({ ...operation, tags: ["experimental"] }),
  })

const error = [ForbiddenError, InvalidRequestError]

/** GitHub through the person's own `gh` (core/rho/github.ts). For the computer itself: no phone may call these. */
export const GitHubGroup = HttpApiGroup.make("server.github")
  .add(
    HttpApiEndpoint.get("github.pulls", "/api/experimental/github/pull", {
      success: GitHub.Pulls,
      error,
    }).annotateMerge(
      about(
        "pulls",
        "List the person's pull requests",
        "In every repo: theirs, open or merged, and the ones waiting for their review.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("github.pull", "/api/experimental/github/pull/detail", {
      query: { url: GitHub.Address },
      success: GitHub.PullDetail,
      error,
    }).annotateMerge(about("pull", "Read a pull request", "Its checks, its change and what was said about it.")),
  )
  .add(
    HttpApiEndpoint.get("github.pullChecks", "/api/experimental/github/pull/checks", {
      query: { url: GitHub.Address },
      success: PullRequest.Checks,
      error,
    }).annotateMerge(
      about(
        "pullChecks",
        "Read a pull request's checks",
        "Every check by name and what it stands at, as the person's own gh sees it.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.get("github.checkLog", "/api/experimental/github/pull/check", {
      query: { url: GitHub.Address, link: Schema.String },
      success: PullRequest.CheckLog,
      error,
    }).annotateMerge(
      about(
        "checkLog",
        "Read a failed check's log",
        "The last lines of one check's log, as plain text, when GitHub keeps one for it.",
      ),
    ),
  )
  .add(
    HttpApiEndpoint.post("github.comment", "/api/experimental/github/comment", {
      payload: GitHub.Comment,
      success: HttpApiSchema.NoContent,
      error,
    }).annotateMerge(about("comment", "Answer in a pull request", "Writes a comment, in the person's name.")),
  )
  .add(
    HttpApiEndpoint.get("github.repos", "/api/experimental/github/repo", {
      success: GitHub.Repos,
      error,
    }).annotateMerge(
      about("repos", "List the person's repos", "Every repo they can reach, and where it already is on this computer."),
    ),
  )
  .add(
    HttpApiEndpoint.get("github.signInState", "/api/experimental/github/sign-in", {
      success: GitHub.SignIn,
      error,
    }).annotateMerge(about("signInState", "Read the GitHub sign-in", "How far the sign-in that was started is.")),
  )
  .add(
    HttpApiEndpoint.post("github.signIn", "/api/experimental/github/sign-in", {
      success: GitHub.SignIn,
      error,
    }).annotateMerge(
      about("signIn", "Sign in to GitHub", "Starts gh's own sign-in and gives the code to type on GitHub's page."),
    ),
  )
  .add(
    HttpApiEndpoint.delete("github.stopSignIn", "/api/experimental/github/sign-in", {
      success: HttpApiSchema.NoContent,
      error,
    }).annotateMerge(about("stopSignIn", "Stop the GitHub sign-in", "Ends a sign-in that still waits.")),
  )
  .add(
    HttpApiEndpoint.get("github.clones", "/api/experimental/github/clone", {
      success: Schema.Array(GitHub.Clone),
      error,
    }).annotateMerge(about("clones", "List repos being copied", "How far each copy is, since the app started.")),
  )
  .add(
    HttpApiEndpoint.post("github.clone", "/api/experimental/github/clone", {
      payload: GitHub.CloneInput,
      success: GitHub.Clone,
      error,
    }).annotateMerge(about("clone", "Copy a repo to this computer", "Starts git clone into a folder of its own.")),
  )
  .add(
    HttpApiEndpoint.delete("github.stopClone", "/api/experimental/github/clone/:id", {
      params: { id: Schema.String },
      success: HttpApiSchema.NoContent,
      error,
    }).annotateMerge(about("stopClone", "Stop copying a repo", "Ends the copy and takes its half-made folder away.")),
  )
  .annotateMerge(OpenApi.annotations({ title: "github" }))
