---
name: ui-motion
description: How things move on any surface (web, iOS, Android, desktop, CLI) at all three scales - micro (icon swaps, number pops, toasts), COMPONENTS (toggles, connectivity buttons, sliders, segmented controls, lists, expanding groups) and SURFACES (control panels, sheets, menus, page changes). Springs in one vocabulary for every platform (spatial vs effects, duration and bounce), the measured Control Center reference, morph-don't-pop, gesture following and velocity hand-off, choreography, interruption, performance and reduced motion. Load before you animate anything, open or close a panel, build a toggle or slider, pick a duration or easing, or when motion looks "cheap", "floaty", "laggy", "bouncy", "robotic" or "pops in". Includes a spring converter, a page checker and a working component reference page.
triggers: ["animation", "animate", "animated", "slide in", "smoother", "hover", "feel dead", "transition", "scroll down", "bouncy", "janky", "pops in", "jumpy", "choppy", "pull to refresh", "drag to reorder", "reorder the list", "micro-interactions"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: craft
---

# Motion

- **Press:** shrink to 0.96 at once on pointer down (60 ms), spring back on release. Any response starts within 100 ms.
- **Timing:** small parts 120-200 ms, panels 250-400 ms, nothing in the interface over 700. Leaving is faster than arriving.
- **Easing:** arriving `cubic-bezier(.2, .8, .2, 1)`, leaving `cubic-bezier(.4, 0, 1, 1)`. Only things a hand moved may overshoot; text, numbers, money and colour never.
- **Come from where it lives:** a menu grows from its button, a sheet rises from the bottom edge. Dim the page first, then move the panel as one piece.
- **Scrolling reveals:** small (12-16 px and a fade), once, and never hide content if the script fails.
- **Only `transform` and `opacity`.** Never `transition: all`, never height, top or width.
- **Reduced motion is required:** `@media (prefers-reduced-motion: reduce)` keeps the end state and drops the movement.

`DETAILS.md` has ready code: press, pull to refresh, numbers, reorder, card, success. `FULL.md` has springs, sliders, lists, pages.
