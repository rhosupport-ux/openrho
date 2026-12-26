---
name: make-a-picture
description: Use when the person wants a picture made, or a picture made here changed - a drawing, a character, a scene, a sticker, a cover - and a picture tool is there, such as the RHOBEAR connector's image tools.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["make a picture", "make me a picture", "make a picture of", "draw me", "draw a picture", "paint me", "generate an image", "generate a picture", "create an image", "create a picture", "make an image", "make a sticker", "make me a sticker", "phone wallpaper", "make a book cover", "make an album cover", "a book cover for", "an album cover for"]
od:
  category: job
---

# Making a picture

Each call costs the person credit. One good prompt beats four guesses.

1. Know what it is for before you ask for it: a phone wallpaper is tall, a page header is wide, a sticker is square.
   Sizes are `square`, `portrait` and `landscape`.
2. Write the prompt as a caption of the finished picture: who or what, doing what, where, in what light. Then the look:
   photo, ink drawing, paper cut-out, cartoon.
   "A brown terrier in a tin bath, soap on its nose, yellow bathroom, morning light, soft cartoon", not "a nice dog".
3. `image.generate` makes three versions in one call. Look at all three and show them; do not call it three times.
4. Give an `operation_id` and use the same one if you have to try again after an error: a repeat is not paid twice.

## Changing one

`image.edit` starts from a picture made here: pass its `id` as `reference_image_id` and say what is to change **and** what
has to stay: "same dog, same bathroom, now with a red towel". It paints the whole picture again, so compare the face
and the colours with the one before. The tool's own listing says which sizes an edit can have.

## Before you say it is done

- Look at the picture. Count fingers and read any letters: painted words are often wrong, so leave words out of the
  prompt and put real ones on top afterwards.
- The links run out. Save the file they choose where they work, and say where it is.
- If a request is blocked, say so in one plain sentence. Do not reword it to get around the block.
- No picture tool here? Say that the Imagine connector in the Marketplace makes pictures, and offer to open it.
