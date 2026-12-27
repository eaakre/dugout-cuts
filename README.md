# Dugout Cuts

A phone-first PWA for vertical (1080x1920, 30 fps) videos. An AI chat app edits a JSON timeline; this app checks it, previews it and exports the MP4 on the device. There is no server, account or API key.

## Put it online (free)

- **Vercel or Netlify:** import this folder as a project. Both detect Vite. Build command `npm run build`, output folder `dist`.
- **Without building:** upload `dugout-cuts-ready-to-host.zip`, still zipped, at https://vercel.com/drop or https://app.netlify.com/drop

Exporting and installing need an `https` address.

## Install on your phone

- **Pixel:** open the address in Chrome, then menu > Add to Home screen > Install.
- **iPhone/iPad (iOS 26 or later):** open it in Safari, then Share > Add to Home Screen.

Drafts belong to the device and the web address. They don't sync, and changing the address starts empty.

## Develop

    npm install
    npm run dev
    npm test
    npm run build

- `src/lib/schema.ts`: the timeline format (Zod)
- `src/lib/bridge.ts`: the AI prompt, reply parsing and checks. Update `RULES` whenever the schema changes.
- `src/lib/freeze.ts` and `src/ui/DrawHandles.tsx`: freeze frames, and dragging arrows, lines and circles on the preview
- `src/ui/Timeline.tsx`, `src/ui/StageEdit.tsx` and `src/ui/EditTab.tsx`: the editor (timeline, dragging on the video, tool row). They call the plain functions in `src/lib/edit.ts`.
- `src/ui/Home.tsx` and `src/lib/cover.ts`: the home screen, with a rendered cover and status for each video
- `src/lib/brand.ts`: the saved brand, and how it's applied to a video
- `src/lib/review.ts`: the pre-export check. It measures text with `src/lib/stack.ts`, which the renderer shares.
- `src/video/Composition.tsx`: what gets drawn. Remotion's web renderer supports a subset of CSS, so test an export after changing it.

## Licensing and privacy

Remotion is free for individuals, non-profits and companies of up to 3 people; larger companies need a paid license (https://remotion.dev/license). Each export sends Remotion a usage ping with the site address, your IP address, and whether the export worked. Your media and text are not sent.
