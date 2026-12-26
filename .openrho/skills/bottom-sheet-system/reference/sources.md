# Sources

Platform guidelines and open-source references consulted for the default behaviours in [SKILL.md](../SKILL.md),
summarized in original words (no text copied).

| Source | License | What it adds |
|---|---|---|
| Apple Human Interface Guidelines, Sheets: https://developer.apple.com/design/human-interface-guidelines/sheets | Apple site terms (read, not copied) | One sheet at a time; close the first before showing another. Medium detent is about half the screen. Grabber in every resizable sheet; tapping it cycles heights and it works with VoiceOver. Swipe down to dismiss, but confirm when there are unsaved changes. Pair Done with Cancel. Long, multi-step flows belong in a full-screen view. |
| Material Components for Android, Bottom sheets: https://github.com/material-components/material-components-android/blob/master/docs/components/BottomSheet.md | Apache 2.0 | Standard (no scrim) vs modal (scrim). Max width 640dp. Half-expanded ratio 0.5. Keep at least 48dp at the top for the drag handle; the handle works with TalkBack and tap-to-cycle. Back gesture closes the sheet. |
| Material Components for Android, BottomSheetBehavior.java (same repo) | Apache 2.0 | Default "significant" swipe speed 500 px/s (0.5 px/ms). |
| vaul by Emil Kowalski: https://github.com/emilkowalski/vaul (src/constants.ts, src/use-snap-points.ts) | MIT | Flick threshold 0.4 px/ms; settle 0.5 s with cubic-bezier(0.32, 0.72, 0, 1). On release: a fast drag goes to the next snap point in its direction (or closes from the lowest); otherwise the nearest snap point. |
| W3C WAI-ARIA Authoring Practices, Dialog (Modal) pattern: https://github.com/w3c/aria-practices/blob/main/content/patterns/dialog-modal/dialog-modal-pattern.html | W3C Software and Document License | Focus moves inside on open; Tab and Shift+Tab stay inside; Escape closes; focus returns to the opener. |

Further reading:
- Nielsen Norman Group, "Bottom Sheets: Definition and UX Guidelines": https://www.nngroup.com/articles/bottom-sheet/
- Material Design 3 guidelines, Bottom sheets: https://m3.material.io/components/bottom-sheets/guidelines
