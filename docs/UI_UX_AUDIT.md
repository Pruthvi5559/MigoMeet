# UI and experience audit

Baseline development 7d03def. Source review covered routes, navigation, Clerk, dashboard, room, media, roster, chat, moderation and session views. Edge used isolated identity and media fixtures. External font requests were blocked in the baseline browser.

| Priority | Finding | Design response |
|---|---|---|
| High | The dashboard marketing copy and large clock competed with the main actions. The mobile hint clipped and the input only accepted codes. | Move product education to a public page. Put creation, validated links, recent meetings and usage in the workspace. |
| High | Valid links opened the connection flow without a separate check of microphone, camera or selected account. | Validate first, preview privately and require an explicit join. Maintain device independence on denial. |
| High | The mobile toolbar wrapped into three lines. Host termination lacked a confirmation step. The creation toast obscured the room header. | Keep one row of essential controls. Put secondary actions in More and confirm leave versus end. |
| High | A shared screen competed with camera tiles. Remote audio lived in removable tiles. | Focus presentations, separate audio, bound rendered video and retain socket identities. |
| Medium | Chat displayed all reaction choices on every message, moved readers to the end on updates and lacked link handling. | Group messages, preserve older-page position and provide message actions, safe links and a latest button. |
| Medium | Session cards repeated metadata and offered no global filters. Detail lacked focus containment. | Filter authorized summaries on the server, then open a native dialog with overview, participants and searchable messages. |
| Medium | Login and pricing relied on bare Clerk widgets. Settings, theme switching and device preferences were absent. | Keep Clerk responsible for authentication and billing, add branded context, usage and local preferences. |
| Medium | Transparent backgrounds, inconsistent labels, a fixed screen wrapper and repeated icon-only actions complicated contrast, keyboard and small-screen use. | Use shared tokens, visible focus, explicit labels, flexible layouts and consistent loading and recovery states. |

The user approved desktop and mobile designs for landing, dashboard, preview and the active room before application edits. Implementation preserves the original JavaScript, React, Vite and Tailwind stack.
