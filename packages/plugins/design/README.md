# Design

An add-on for OpenRho: slides, price lists and invoices, made in the chat the person already has.

- **Skills.** `skills/slides` and `skills/price-list` bring a frame (the page size, the keys, printing, fonts, a check for words that
  are cut off, too small or on top of each other) and say what such a page needs. The look is the model's own, made from the subject.
  `skills/invoice` is a finished sheet that adds itself up. OpenRho picks them from what the person says (`signals` in each header).
- **Save as PDF.** A button above the page beside the chat, there only while a page made here is on screen. One page per slide.
- **Nothing from the internet.** Fonts are copied in from their pinned packages when it is built, with their licences.

```sh
bun run build   # dist/: what the package ships
bun run test
bun pm pack     # the .tgz the add-on list names
```

A skill the person has with the same name stays theirs.

Until 0.1.0 it also had twelve finished looks. A blind comparison on five requests (2026-12-22) went 4 to 1 against them: a small model put
volcanoes on daisies, and drew better alone. That is why there are frames here and no looks.
