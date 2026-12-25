# Meeting room layout

The Layout button and More options open the same menu. Settings uses the same list. The stored Gallery value remains `Grid`. Layout preferences are local to the current user. Pins, per-camera framing, temporary source visits, zoom and self-view position last for the current call.

## Viewing a meeting

- Automatic centers one camera, floats self-view over a single remote camera and uses a gallery for groups. A presentation takes priority over speaker changes.
- Gallery keeps shares in the grid. Side-by-side limits each page to two equal cells and stacks them when narrow. Speaker waits 850 ms for a sustained change and holds the last speaker through silence. Presentation uses a gallery while waiting for a share. Focus only hides thumbnails.
- Pin from the tile options. View share temporarily switches away from a pinned camera. Back to pin returns to it. Presenter opens the sharing participant's camera. Unpin restores the selected layout.
- Drag the divider or use Left and Right in 10 px steps. Home and End choose the limits. Double-click or use Restore default width for 270 px. The stage constrains the displayed width.
- Move self-view using its move button and arrow keys. The resize handle accepts Left and Right. Use camera options for Fit or Fill. Only Fill crops. Presentations always use Fit before an explicit pinch gesture.
- Swipe across cameras or use page buttons. The waveform shortcut goes to an off-page speaker. On a short landscape display, Hide controls frees the dock and header space.

## Geometry and media

`components/meeting/layout.js` selects focus independently of geometry. The grid observes its actual flex area after the application header, dock, safe areas and any side panel have taken space. Gallery candidates reserve 10 px gaps and 48 px for a pager when needed. Desktop minimums start at 160 × 90. Phones allow narrower cells and prefer taller rows. Maximize readable tile count first. For equal counts the score rewards fitted video after a 32 px label allowance (50%), visible count fraction (35%) and used tile area (15%). It penalizes ratio mismatch and empty cells and favors a balanced four-person grid. The final page keeps its slot dimensions. The sidebar uses natural thumbnail heights. Narrow stages move cameras below the main source.

`VideoGrid.jsx` keeps audio mounted by remote socket ID outside the visible page. Camera and share keys differ. `attachTrack.js` attaches each element and removes media listeners on cleanup. The view never stops tracks. Video dimensions update on metadata and resize. LiveKit, signaling, authentication and server endpoints are unchanged.

## Verification

Run from the client directory.

```sh
node --test test/layout.test.js
npm run lint
npm run build
```

The Node suite covers 13 viewport sizes including two short landscape sizes, 13 participant counts from 1 to 100 and six source ratios. It models available stage bounds with and without panels. It also checks focus precedence, pagination, listener cleanup and simulated track rotation. These are geometry and lifecycle tests.

For a browser regression run, start the development server with `npm run dev` and open `/test/room.html?count=8&test`. The fixture uses the production grid and controls, a canvas screen and synthetic audio attachment counters. It checks tile bounds, screen Fit, keyboard resizing, paging, collapsing, stable screen identity and audio attachment counts where applicable. Read the document title for PASS or FAIL. Try `?camera&count=2&test`, `?camera&count=9&test` and `?count=25&panel&test` at desktop, phone and landscape sizes. This entry is excluded from the normal application build.

Browser rendering and live calls remain unverified in this environment. Before merge, compare real captures against the review mockups, verify screen reader navigation, rotate a physical phone, exercise touch zoom and fullscreen, and listen from a second client while paging, pinning, opening panels and stopping a share. Confirm that the connected room and publications stay unchanged. No live performance benchmark has been recorded.
