# MigoMeet design system

Tailwind 4 supplies utilities and cascade layers. client/src/index.css defines shared tokens, responsive workspace patterns and components. The shared light theme in client/src/sky.css uses the original client/public/layout_bg.png at its native proportions on the marketing hero, account screens, workspace and lobby. Long workspace pages keep the sky anchored to the viewport so the blue stays visible as session history grows. Dark mode uses solid surfaces. The lazy room route adds client/src/pages/room.css for media and panels.

| Role | Light | Dark |
|---|---|---|
| Canvas | #F7F9FC | #111318 |
| Panel | #FFFFFF | #1C2028 |
| Body | #101D39 | #F1F5FF |
| Secondary | #435571 | #BBC6D8 |
| Primary fill | #004CFF | #004CFF |
| Link | #004CFF | #94BAFF |
| Divider | #DFE5EF | #373F50 |
| Error | #B52339 | #FF9FAE |

Urbanist loads locally from client/public/fonts with a Segoe UI fallback. The font license is in the same folder. Reserve large type for the landing headline, personalized welcome and clock. The dashboard places the meeting actions and monthly allowance opposite the clock. Three recent meetings share one surface, with full history in Sessions. At 1150 px the history stacks. At 900 px the clock moves above the welcome and at 600 px the actions stack. Keep rounded primary actions distinct from compact in-call controls.

At 900 px and below the workspace stacks, navigation collapses and meeting controls move to More. At 600 px and below dialogs become sheets. Short rooms compact below 510 px height. The gallery responds to its own measured space. Share content uses contain and never mirrors. Local camera mirroring is optional.

The startup script in client/index.html reads migo.theme and migo.reduce before React mounts. System follows matchMedia. Meeting chrome always uses the dark palette. components/UI.jsx supplies Modal, Icon, State, Avatar, Theme, Logo, FAQ, and Boundary. Use semantic buttons and links with blue, pale, plain and red variants. Reuse Join, Devices, Message and Usage for their corresponding workflows. Lucide provides the icons. The landing preview is an illustration, with no interactive-looking controls in the tab order.
