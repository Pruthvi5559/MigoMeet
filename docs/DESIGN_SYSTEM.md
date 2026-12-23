# MigoMeet design system

Tailwind 4 supplies utilities and cascade layers. client/src/index.css defines shared tokens, responsive workspace patterns and components. The lazy room route adds client/src/pages/room.css for media and panels.

| Role | Light | Dark |
|---|---|---|
| Canvas | #F7F9FC | #111318 |
| Panel | #FFFFFF | #1C2028 |
| Body | #111C34 | #F1F5FF |
| Secondary | #53637A | #BBC6D8 |
| Primary fill | #215CE4 | #215CE4 |
| Link | #1C56D3 | #94BAFF |
| Divider | #DFE5EF | #373F50 |
| Error | #B52339 | #FF9FAE |

Use the system UI stack headed by Segoe UI, monospace for codes and tabular time where practical. Desktop titles use 36 px, section headings 23 px, cards 19 px and body 15 px. Mobile titles use 28 px and body 14 px. Display type is reserved for the landing page. Prefer 4 or 8 px spacing steps, 10 px control radii, 14 px tiles, 16 px panels and circular avatars. The main workspace is capped at 1200 px with narrower dashboard and settings containers.

At 900 px and below the workspace stacks, navigation collapses and meeting controls move to More. At 600 px and below dialogs become sheets. Short rooms compact below 510 px height. The gallery responds to its own measured space. Share content uses contain and never mirrors. Local camera mirroring is optional.

The startup script in client/index.html reads migo.theme and migo.reduce before React mounts. System follows matchMedia. Meeting chrome always uses the dark palette. components/UI.jsx supplies Modal, Icon, State, Avatar, Theme, Logo, FAQ, Boundary and the line motif. Use semantic buttons and links with blue, pale, plain and red variants. Reuse Join, Devices, Message and Usage for their corresponding workflows. Lucide provides the icons. The landing preview is an illustration, with no interactive-looking controls in the tab order.
