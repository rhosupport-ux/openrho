---
name: write-down-audio
description: Use when the person has a recording - a voice memo, a meeting, an interview, a call, a video's sound - and wants the words, a summary or subtitles.
license: MIT, Copyright (c) 2026 Sun Sponge, LLC
triggers: ["transcribe", "transcribe this", "transcript of", "write down this recording", "write this recording down", "write down what they said", "voice memo", "voice note", "recording of the meeting", "meeting recording", "recorded meeting", "recorded interview", "interview recording", "minutes from the recording", "subtitles for", "captions for"]
od:
  category: job
  subjects: [".mp3", ".m4a", ".wav", ".ogg", ".opus", ".flac", ".aac", ".amr"]
---

# Writing down a recording

`speech.transcribe` in the RHOBEAR connector turns sound into text. It is paid by the length of the recording.

1. Find out how long it is and which language: `ffprobe` shows the length. Tell the person before a long one.
2. A video, or a file over 34 MB: take only the sound, small. Speech loses nothing by it.
   `ffmpeg -i talk.mp4 -vn -ac 1 -ar 16000 -b:a 48k talk.mp3`
3. If the tool says it is too long for one call, cut it at pauses and join the texts in order.
4. Pass the file from a script, never typed out:

```js
const audio_base64 = (await Bun.file("talk.mp3").bytes()).toBase64()
```

   with `filename`, and `language` when you know it ("en", "es"). `accurate` is the usual model; `fast` is English only.
   Give an `operation_id` and use the same one when you try again: then a repeat is not paid twice.

## What to hand over

- Save the full text beside the recording first. Then the summary, if they want one.
- It does not say who is speaking. Do not guess names; ask, or write "one person says".
- Names, numbers and prices are where it mishears. Mark the ones you are not sure of and say at what point they come.
- In a summary: what was decided, who does what, by when. Only what was said.
- It gives no times for the words. For subtitles say so, and do not make times up.
- No tool here? Say that the Voice connector in the Marketplace writes recordings down, and offer to open it.
