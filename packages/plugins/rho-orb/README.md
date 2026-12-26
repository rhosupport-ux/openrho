# Rho orb

A small orb on your desktop. Click it, talk, and it answers out loud. Double click opens the chat, right click turns it
off, and you can drag or throw it. It is an add-on: Marketplace, Add-ons, Get.

The orb brings a window and nothing else. The app listens, sends the question to the chat on screen and reads the
answer (`ctx.voice`), so the model, the voice and the account are the ones you already use.

- `src/main.ts` and `src/page/`: the orb's window, its place on the screen and its drawing.
- `src/window.ts` and `src/talk.ts`: the talking, in the app window.
- `src/page/js` and `src/page/rho1` are the approved drawing, pinned in `src/page/PINNED`. Never edit them here.
- `src/page/still`: one picture of that drawing for each state, for a computer without a graphics card, where the moving
  one would take the whole processor.

```sh
bun run build && bun pm pack   # rho-orb-<version>.tgz, what the add-on list names with its sha256
```
