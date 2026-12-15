# Plunko pufferfish: the source art and how the icons are built

The mascot and the logo are the blue pufferfish (founder rebrand, 9 Dec 2026). The squid SVGs
in this folder (`kobby-*.svg`) are the retired mascot, kept for history only; nothing in the
app reads them.

## Files

| File | What |
|---|---|
| `plunko-favicon.svg` | The pufferfish on a white square, 823 x 823. Blue `#0062FF` line art with white fills (eye, fin, belly). The app's accent colour is this exact blue. |
| `kobby-*.svg` | The retired squid. Not used. |

## What is built from it

`scripts/build-icons.cjs` renders every icon from `plunko-favicon.svg` with sharp (see the
script's header for how to run it). Re-run it after any change to the SVG.

| Output | How |
|---|---|
| `assets/images/icon.png` (1024, opaque) | The fish on white, about 11% margin each side. |
| `assets/images/android-icon-foreground.png` (1024, transparent) | The fish sized so every painted pixel sits within 300 px of the centre: inside Android's 66 dp safe circle (313 px at 108 dp = 1024 px), bubbles included. The adaptive background is the colour `#FFFFFF` in `app.config.ts`, matching `icon.png`. |
| `assets/images/android-icon-monochrome.png` | The blue line art only: white fills become transparent, so a themed icon keeps the eye, fin and belly instead of a solid blob. Same size and place as the foreground. |
| `assets/images/favicon.png` (48) | Expo's web favicon (`web.favicon` in `app.config.ts`); the web export turns it into `/favicon.ico`. |
| `site/favicon.png` (64), `site/apple-touch-icon.png` (180) | The static pages' `/favicon.png` and Apple icon (copied into the web export by `scripts/copy-legal.mjs`). |
| `site/img/kobby.png`, `.webp` (320) | The mascot on the static pages. The file name is old; the picture is the fish. |

`assets/images/plunko-fish.png` (512, transparent) and `splash-icon.png` (400) came with the
rebrand and are used as they are: the in-app mascot and wordmark, and the splash on `#0B0F1A`.

## Not done yet (needs a designer)

- **Moods.** The brand art has one pose, so `Mascot` maps `idle`, `thinking` and `celebrating`
  to the same picture. New poses drop in at `MASCOT_IMAGES` in `components/kobby/ui.tsx`.
- **The navy wordmark** ("plunko" in navy) is for light surfaces only (store art, the white icon,
  the share card). On the app's dark background the wordmark is the fish plus light text
  (`Wordmark` in `components/kobby/ui.tsx`); there is no light-on-dark wordmark file yet.
- **Small sizes.** At 48 px and below the spikes and bubbles get busy; a simplified favicon
  (the fish without bubbles) would read better.
