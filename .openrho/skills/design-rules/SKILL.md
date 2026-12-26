---
name: design-rules
description: The build rules every screen is held to, and one command that checks a page against them at phone and desktop width. Points to the rule skills (ui-states, ux-laws, ui-motion, typography, oklch-colour, depth-light, corners-spacing, honest-commerce) and the saas-flows recipes. Load before you build or review any page, app screen, form, pricing page, checkout or settings screen, and before you say a page is done.
triggers: ["check the design", "phone and desktop"]
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
od:
  category: check
---

# Check the page

Before you say it is done:

```sh
node "<this folder>/run.mjs" index.html
```

It opens the page at 390 and 1440 px and lists scripts that stop, and faults in type, corners, depth, motion, layout and selling. Fix each one, or say why it is right here. If it cannot run, say so and check by eye.

Then look at both widths yourself:

- At 390 px nothing scrolls sideways or gets cut, and text keeps 16 px from both edges.
- No words over the moving part of the picture.
- The first screen says what this is, in the person's own words, with one clear action.
- Nothing made up: no numbers, ratings, reviews, prices, services, phone numbers or "most popular" the person did not give. Leave a clear blank like `[your phone number]` and list the blanks in your reply.
- It would not fit another business if you swapped the name.
