---
name: pick-a-voice
description: Use when the person wants to hear, choose or adjust a RHOBEAR voice - for reading aloud, a phone line, an agent or an app - or to hear a sentence spoken.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["pick a voice", "choose a voice", "find a voice", "find me a voice", "change the voice", "which voice", "which voices", "hear the voices", "hear a voice", "hear this spoken", "sample of the voice", "voice for my phone line", "voice for the phone", "voice for my agent", "a different voice", "a warmer voice", "a calmer voice"]
od:
  category: job
---

# Choosing a voice

1. Ask what it is for only if you cannot tell: a phone line needs calm and clear, a story needs warm and slow.
2. `voices.list` names them all. Offer three that fit, each with one line on why. Not the whole list.
3. Let them hear before they choose. `voices.sample` without `text` plays a recorded example and is free.
   Give the link: nobody chooses a voice by reading about it.
4. Then one take of their own words, with `text`. This one is paid, and short: one or two sentences.
   Use the sentence people will really hear: "Hi, this is Dana at Clover Dental."

## How it speaks

- `instructions` is a short note such as "warm and unhurried". Only voices marked `instructable` follow it.
- `voices.style_set` saves such a note for everything that comes after. Say what it replaces, and that "" takes it back.
  Set it only when they asked for it to stay.

## Keep in mind

- Links to their own words stop working after about 15 minutes. Save the file if they want to keep it.
- Some voices owe a credit, or send the words to somebody else: the list says so in `credit` and `notice`. Tell them.
- A sample is a test, not a way to read out a long text. For that they use Listen under an answer, or the voice API.
- Never offer to copy a real person's voice from a recording that person did not agree to.
- No tool here? Say that the voices come with the Voice connector in the Marketplace, and offer to open it.
