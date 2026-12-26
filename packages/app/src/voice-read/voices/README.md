# Test voices

The nine voices in `settings/voice/samples/*.mp3`, decoded once to 8 kHz mono 16-bit little-endian PCM, the first
three seconds of each, so the wild tests read real speech without an mp3 decoder. The source files stay where they are;
these are only for the tests.

Regenerate from `packages/app` with:

```sh
for name in alba cal fantine june michael otis rhett rowan wren; do
  ffmpeg -v error -y -i src/settings/voice/samples/$name.mp3 -t 3 -ar 8000 -ac 1 -f s16le src/voice-read/voices/$name.pcm
done
```
