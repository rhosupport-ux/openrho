# OpenRho visual answers

The OpenRho web and Electron apps share the assistant message component and ship these browser assets from the revision recorded in PINNED. To refresh the assets, use the same files from the corresponding revision in `rhobear-builds/cloud/src/widgets`. The rendering schema, calculator, and browser behavior are covered by the pinned schema tests (`node --test test/visual-widget-schema.test.mjs` from `packages/app`) and the Cloud responsive capture script.

The house look in `rhobear-design/` is pinned on its own (`rhobear-design/PINNED`), to the same revision as the app, so an answer never shows an older look than the chat around it.

The browser modules are excluded from local lint rules so both apps can ship the pinned files byte for byte.

For hosted image strips, set `VITE_RHOBEAR_VISUAL_WIDGET_FRAME_URL` at build time to the HTTPS URL of the RHOBEAR Cloud visual widget frame. That frame requests thumbnails through the Cloud proxy, which verifies the signed image tickets. On builds without a configured image frame, chat can still display all other widget types locally.
