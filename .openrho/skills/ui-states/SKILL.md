---
name: ui-states
description: The ten states every screen must design before it ships (empty, loading, error, no internet, slow network, no search results, permission denied, session expired, form validation, success) - what each must say and do, the timing thresholds, the three kinds of empty, keeping the person's work, accessible announcements, and per-platform patterns (web, iOS, Android, desktop, CLI). Load before you design, mock, build or review any screen, flow or phone emulated screen, when a screen goes blank or spins forever, or when someone asks for "all the states". Includes a Playwright harness that forces each failure (offline, slow, 401, 403, 500, empty) on a real page and screenshots what the person sees.
triggers: ["empty state", "loading", "no internet", "offline", "internet is gone", "error message", "error screen", "login screen", "login", "sign up", "no results", "wifi", "blank screen", "stuck", "spinner"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# States

Each state says what happened, why if known, and what to do now. It keeps the person's work.

- **Empty, first time:** what this place is for and one button that fills it. **Emptied:** "All caught up." Never a bare "No data".
- **Loading:** nothing for the first 300 ms, then a skeleton in the shape of the real content. A spinner only inside a button.
- **Slow:** after 5 s say it is still working; after 10 s show progress and Cancel.
- **Error:** where it happened, in plain words, with Try again. Never clear what they typed. Never "Something went wrong" alone.
- **Offline:** keep showing saved content under a slim banner, and carry on by itself when back.
- **No results:** repeat the search, then offer a fix: spelling, clear filters, close matches.
- **Not allowed:** say who can allow it. Ask for a permission only when it is needed, with the reason, once.
- **Signed out:** sign in on top of the page and finish what they were doing.
- **Form mistakes:** check when they leave the field; message under it, how to fix it, icon as well as colour, `aria-invalid`. Leave the submit button on.
- **Success:** say exactly what is done and what comes next. Undo beats "Are you sure?".
- **Say changes out loud:** `role="status"` for progress, `role="alert"` for errors.

Force each one: `node "<this folder>/states_harness.mjs" <url> --api "<pattern>"`. `FULL.md` has phones, desktop and command line.
