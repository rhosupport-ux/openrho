---
name: ui-states
description: The ten states every screen must design before it ships (empty, loading, error, no internet, slow network, no search results, permission denied, session expired, form validation, success) - what each must say and do, the timing thresholds, the three kinds of empty, keeping the person's work, accessible announcements, and per-platform patterns (web, iOS, Android, desktop, CLI). Load before you design, mock, build or review any screen, flow or phone emulated screen, when a screen goes blank or spins forever, or when someone asks for "all the states". Includes a Playwright harness that forces each failure (offline, slow, 401, 403, 500, empty) on a real page and screenshots what the person sees.
---

# The ten UI states

The ten UI states are required before any screen ships. The
happy path is one state of eleven; most of a product's real life is in the other ten. This skill is what each one
must contain, so a screen never shows a blank, a dead end or a lost draft. 

## The rule every state follows
Each state answers three questions in this order: **what happened, why (if we know), what can I do now.** It keeps
the person's work. It offers a way forward or a way back, never neither. It says it in the product's voice
(plain words, no codes as the message, no blame).

## 1. Empty: there are three empties, design each
| Kind | When | What it shows |
|---|---|---|
| First use | nothing has ever been here | what this place is for, one primary action to fill it ("Connect your first computer"), optionally a sample. This is onboarding, not an error |
| Cleared | the person emptied it (inbox zero, all tasks done) | a quiet confirmation ("All caught up"), no big call to action |
| Filtered to nothing | filters or a search hide everything | that state is §6, not this one |
Never a bare "No data". Never an empty table with headers and no rows.

## 2. Loading: make the wait feel short
Response-time limits (Nielsen): under **0.1 s** feels instant (show nothing); under **1 s** keeps the flow (no
spinner needed, maybe a subtle busy cursor); over **1 s** needs a visible indicator; over **10 s** needs progress
and a way out.
- **Delay before showing a loader: about 300 ms,** then keep it at least about 500 ms once shown, so fast loads
  don't flash a spinner.
- **Skeletons** for content with a known shape (lists, cards, a profile): same layout and size as the real thing
  so nothing jumps when it lands (a skeleton fades into the content; a calm skeleton does not need to pulse).
  **Spinners** only for small, shapeless waits (a button's own action).
- **Optimistic UI** for actions that almost always succeed (like, rename, toggle): show the result at once, undo
  quietly if the server refuses, and say so.
- Show what is already known (the header, cached items) while the rest loads; never blank the whole screen.

## 3. Error: say what went wrong and how to fix it
- Plain message + cause if known + the action: "Couldn't save your changes. The server didn't answer. **Try
  again**." The technical detail (status, error id) goes small underneath for support, copyable.
- **Keep everything they typed.** An error never clears a form or a composer.
- Errors attach to where they happened: a failed row shows its own retry; a failed page section shows a section
  error, not a full-page crash.
- Retry with backoff for transient failures; after two failures, offer the support line and the error id.
- Never blame ("You entered invalid data"), never a stack trace, never "Something went wrong" alone.

## 4. No internet: never a blank screen
- Detect it from **failed requests**, not only `navigator.onLine` (which is true on a captive portal or a dead
  Wi-Fi). On phones use the platform's reachability (`NWPathMonitor`, `ConnectivityManager`).
- Keep showing what is cached, marked as "Offline: showing what was saved at 14:02". Queue writes where safe and
  say they will send when back; disable what truly needs the network and say why on the control.
- A slim banner (not a modal) while offline; when the connection returns, a short "Back online" and sync on its
  own: no reload button needed.

## 5. Slow network: show progress, not a frozen spinner
- Past about **3-5 s**, change the words: "Still working… large files take a minute." Past about **10 s** show
  progress (bytes, steps, "2 of 5"), and a **Cancel**.
- Uploads and generations always show determinate progress when the size is known.
- Load the cheap parts first (text before images, low-res before full), and time out with a real error rather than
  spinning forever: every request has a timeout and every timeout has a state.

## 6. No search results: suggest, don't dead-end
- Repeat the query ("No results for 'corvete'"), then help: a spelling fix ("Did you mean corvette?"), the active
  filters with a one-tap "Clear filters", broader or related terms, popular items, or a way to ask/request it.
- Never show "0 results" with nothing else, and never auto-swap the query silently: say what you searched instead.

## 7. Permission denied: explain why and give a way back
- Two different denials: **the OS** (camera, mic, files, notifications) and **the product's access rules** (role, plan,
  sign-in).
- OS: ask **in context** at the moment it is needed, after a short explanation of why ("To dictate, the app needs the
  microphone"). Phones may only show the system prompt once: when it is denied, explain and **deep-link to
  Settings**; never loop the prompt (the "take no for an answer" rule, honest-commerce skill).
- The product's: say what is missing and who can grant it ("Only the workspace owner can change billing. Ask them for access"),
  with a path back to where they were. No entitlement yet is an invitation to sign up, never a silent redirect.

## 8. Session expired: save their work before you lock them out
- **Before** expiry: if a timeout exists, warn at least 20 s ahead with a one-tap "Stay signed in" (WCAG 2.2.1).
- **At** expiry: re-authenticate **in place** (a sheet over the page), then finish the action they were doing.
  Never redirect to a login page that throws away the form; drafts are kept locally (encrypted where sensitive)
  until the action completes.
- Background refresh tokens so most people never see this state.

## 9. Form validation: flag the mistake right where it happens
- Validate a field **when the person leaves it** (blur), not on every keystroke; once a field has shown an error,
  re-check it as they type so the error clears the moment it's fixed.
- The message sits **under the field**, says how to fix it ("Use 8 or more characters"), keeps their input, and
  uses colour **plus** an icon and text (never colour alone). The field gets `aria-invalid="true"` and
  `aria-describedby` pointing at the message.
- On submit with errors: focus the first wrong field and show a summary at the top with links to each.
- Don't disable the submit button to hide errors (people can't tell why it's dead); let them press it and show what
  is missing. Don't ask for what you already know (Parkinson's law, the UX laws skill).
- Match the input to the data: `type`, `inputmode`, `autocomplete` so phones show the right keyboard and autofill.

## 10. Success: confirm it, celebrate it, show what's next
- Confirm **specifically** ("Payment complete. $19 for 200 credits"), not "Success!".
- Celebrate in proportion: a toast for a save, the success check for a task, confetti for the **first purchase
  only**.
- Then **what's next**: the obvious next action, and for purchases the loop back to where they came from (never "end of the line").
- Prefer **undo** over "Are you sure?" for reversible actions: act at once, offer Undo in the toast for about 5-10 s.

## Announcing state changes (all platforms)
Screen readers don't see a spinner turn into content. Use a polite live region (`role="status"`) for loading done,
saved, results counts; `role="alert"` only for errors that need attention now. iOS `UIAccessibility.post`
announcement; Android `announceForAccessibility` / live regions in Compose (`liveRegion` semantics).

## Platforms
- **Web:** every `fetch` has a timeout (`AbortSignal.timeout`), an error branch and an offline branch.
- **iOS / Android:** the same ten states in emulated screens **before** any phone build;
  test with Network Link Conditioner (iOS) or the emulator's network settings (Android), airplane mode, a revoked
  permission, an expired token.
- **Desktop (Electron, pywebview):** plus "the local service isn't running" (e.g. the local model): say so and
  offer to start it; never a localhost error page.
- **CLI:** errors to stderr with a non-zero exit code, a one-line cause and the fix command; progress on stderr
  only when it is a TTY; `--json` mode returns the same states as fields (`status`, `error.code`, `error.hint`).

## Anti-patterns
- A blank white screen while loading, offline or after an error. A spinner that never ends.
- "Something went wrong." with no action. An error that clears the form. A login redirect that loses the draft.
- "No results." alone. A permission prompt on first launch with no context; re-prompting after a no.
- A disabled submit button with no reason. Errors shown only in red.
- "Success!" with nothing next. "Are you sure?" for a reversible action.

## Verify before you say done
1. Fill in the state matrix for the screen: one row per state, each with a mock or screenshot (light and night,
   390 and 1440). A missing row means the screen is not done.
2. Run `node states_harness.mjs <url> --api "<url pattern of the screen's API>" --out <dir>` (needs
   Playwright, found the same way as background-design's `qa.mjs`; `--browser <path>` picks a Chromium). It loads the page under
   normal, slow (2 s latency), offline, 401, 403, 500 and empty-list responses, screenshots each at 390 px, and flags
   any condition that shows a **blank screen**, an **unchanged screen** (the failure was silently ignored), or **no
   live-region announcement**. Compare each screenshot with this skill's section for that state.
3. Phones: the same conditions with the platform tools in Platforms, on the emulated screens first.

## Sources
Jakob Nielsen, response time limits (0.1 / 1 / 10 s); Nielsen Norman Group on skeleton screens, empty states,
error message guidelines and progress indicators; WCAG 2.2 SC 2.2.1 Timing Adjustable, 3.3.1 Error Identification,
3.3.3 Error Suggestion, 4.1.3 Status Messages, 1.4.1 Use of Color; Apple HIG (Requesting permission; Loading);
Material 3 (progress indicators, snackbars with undo); GOV.UK Design System (error summary, validation on submit).
Harness tested: a page that handles every state (7 of 7 ok) and one that does not (6 of 7 flagged: blank
screens, an ignored offline, no announcements, blank while waiting).
