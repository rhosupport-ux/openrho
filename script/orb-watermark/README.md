# Rho orb frames

The welcome-screen asset comes from `rhobear75/rhobear-north-star` at `bc634bc8902ea0c63a7fffcb6ba576ac3acef4e4`, with Three.js 0.160.0. The capture script serves a local copy of `tools/sprintboard/web/orb.html` and records each frame's glass outline, plasma and swimmers separately.

Run from the repository root with Node.js, Playwright and its Chromium browser, Python 3, Pillow and NumPy. Set `ORB_CHROMIUM` to a Chromium executable to use an existing installation.

```sh
node script/orb-watermark/capture-orb.mjs /path/to/north-star/tools/sprintboard/web /path/to/three.module.js /tmp/rho-captures
python3 script/orb-watermark/build-frames.py /tmp/rho-captures \
  --out /tmp/rho-frames --source-still /tmp/rho-source.webp \
  --asset packages/tui/src/component/orb-watermark-frames.ts
```

The converter keeps one byte of Braille dot bits per cell in each mask, in rim, plasma and swimmers order. It writes 72 frames per size at 15 fps. The TUI samples that loop at 12 FPS and uses the brightest occupied layer's color when layers share a cell. To embed existing browser mock frames, pass `--pack-only` and use `--out` to point to the directory containing their `index.json`.
