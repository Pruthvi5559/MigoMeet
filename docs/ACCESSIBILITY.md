# Accessibility review

Target WCAG 2.2 AA. This is a scoped engineering review, not a conformance certification.

## Implemented behavior

- Keyboard users can submit meeting codes with Enter, navigate with native links and operate labeled icon buttons. Native dialogs contain focus, handle Escape and restore the opener when it remains mounted. Room panels move focus to the panel and make the covered video grid inert on small screens.
- Status text, device error messages, muted icons, host labels, hand indicators and activity messages supplement color. Chat is a log and draft text stays available after an unconfirmed send. Device choice uses native selects.
- Browser motion preferences and the local reduced motion switch suppress CSS transitions. Focus indicators and legible text colors use the shared palette. Most controls target 44 px. Compact tile and device actions need additional touch testing.
- Browser checks cover Escape and focus restoration, keyboard join, native checkboxes, theme persistence, invalid input feedback and page overflow across portrait and landscape sizes.

## Evidence and remaining work

The final axe-core 4.14.1 rerun on 2026-12-23 reported zero violations across 17 Edge fixture scans. Landing, dashboard, preview, room, sessions, settings, dark dashboard and pricing were scanned at 390 and 1440 px. Chat during screen sharing was scanned at 1440 px. Rules were tagged wcag2a, wcag2aa, wcag21aa and wcag22aa. The original prohibited aria-label finding on the connection indicator did not recur after adding the image role. The scanner reported violations only. Manual checks and rules needing human review remain outside this result.

Check NVDA with Edge, VoiceOver with Safari, 200% and 400% zoom, high contrast mode, captions for any future recorded content, mobile keyboards and keyboard-only moderation with multiple speakers. Test Clerk-hosted content, dynamic device errors and live announcements separately. Third-party widgets were fixtures here. MigoMeet has no live captions or transcription feature.
