# vcs

## GET /api/vcs/pushed

The branches agents pushed from their chats, as git wrote it down, with size and pull request. Without a session: every chat's, as last seen, without asking GitHub.

Parameters:
- `sessionID?: string` Only this chat, with what GitHub says of its pull requests now.

Returns: `Pushed.List`

## POST /api/vcs/pushed

With the person's own gh, in their name. For the computer itself: no phone may call it.

Body:
- `sessionID: string`
- `repo: string`
- `branch: string`
- `draft: boolean`

Returns: `Pushed.Info`

## POST /api/vcs/init

Initialize a repository using the selected VCS provider in a markerless project's directory and refresh its location services. Omitting provider defaults to git; built-in git and hg providers support initialization. An unknown provider returns 400; a registered provider without init returns 501.

Parameters:
- `provider?: string` VCS provider to initialize. Defaults to git.

Returns: nothing

## GET /api/vcs

Get current and default branch information for the requested location.

Returns: `{ location: Location.PublicRef; data: Vcs.Info }`

## GET /api/vcs/base

Infer a local review base from named branch creation history, or the repository default only when currently on that branch. Returns null before the first commit or when the provider lacks base metadata; ambiguous Git history requires an explicit base on diff requests.

Returns: `{ location: Location.PublicRef; data: Vcs.Base }`

## GET /api/vcs/status

List uncommitted working-copy changes relative to the requested location.

Returns: `{ location: Location.PublicRef; data: Vcs.FileStatus[] }`

## GET /api/vcs/branch

List local and remote branches available at the requested location.

Parameters:
- `search?: string`
- `limit?: string`

Returns: `{ location: Location.PublicRef; data: Vcs.BranchList }`

## GET /api/vcs/diff

Diff HEAD to the working copy (working), the base merge-base to the working copy (branch), or the base merge-base to HEAD (committed). Omitting base preserves repository-default comparison; supplying it overrides the comparison without saving it.

Parameters:
- `mode: "working" | "branch" | "committed"`
- `base?: string`
- `context?: string`
- `untracked?: "files" | "folders"`

Returns: `{ location: Location.PublicRef; data: FileDiff.Info[] }`

## GET /api/vcs/pull-request

The pull requests of the location's GitHub repository, newest first, read with the person's own signed-in `gh`. `access` says why the list is empty when `gh` is missing or signed out, or the folder has no GitHub remote. 30 by default, 100 at most.

Parameters:
- `state?: "open" | "all"` Defaults to open.
- `limit?: string`

Returns: `{ location: Location.PublicRef; data: PullRequest.List }`

## Types

- `FileDiff.Info`: `{ file: string; patch: string; additions: number; deletions: number; status: "added" | "deleted" | "modified"; more?: true }`
- `Location.PublicRef`: `{ directory: string }`
- `PullRequest.Info`: `{ number, title, state, url, branch, base, author, updatedAt, checks, review, conflict, openedBy }`
- `PullRequest.List`: `{ access: "ready" | "no_gh" | "signed_out" | "no_remote"; items: PullRequest.Info[] }`
- `Pushed.Info`: `{ sessionID: string; agent: string; repo: string; branch: string; base: string; folder: string; at: number; files: number; additions: number; deletions: number; page: string; pull: PullRequest.Info; live: string }`
- `Pushed.List`: `{ access: "ready" | "no_gh" | "signed_out" | "no_remote" | "not_asked"; items: Pushed.Info[]; here: Pushed.Info }`
- `Vcs.Base`: `{ name: string; ref: string; source: "reflog" | "default" }`
- `Vcs.Branch`: `{ current?: string; default?: string; ahead?: number; behind?: number; unpushed?: number; upstream?: string }`
- `Vcs.BranchList`: `string[]`
- `Vcs.FileStatus`: `{ file: string; additions: number; deletions: number; status: "added" | "deleted" | "modified" }`
- `Vcs.Info`: `{ provider?: string; branch: Vcs.Branch }`
