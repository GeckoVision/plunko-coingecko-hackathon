// Builds the Plunko icon set from assets/images/source/plunko-favicon.svg (the pufferfish):
// icon.png, the Android adaptive foreground and monochrome layers, the Expo web favicon, and the
// static site's favicon, apple-touch-icon and mascot. sharp is not a project dependency (it is
// heavy and only this script needs it), so run it from any folder that has sharp installed:
//
//   node scripts/build-icons.cjs <path to this repo>
//
// with NODE_PATH pointing at that folder's node_modules, for example
//   NODE_PATH=/tmp/icons/node_modules node scripts/build-icons.cjs .
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const repo = process.argv[2];
const svgPath = path.join(repo, "assets/images/source/plunko-favicon.svg");
const svg = fs.readFileSync(svgPath, "utf8");
// The fish alone: drop the white square behind it.
const fishSvg = svg.replace(/<rect[^>]*\/>\n?/, "");

async function rasterFish(density = 600) {
  // Trimmed fish on a transparent background, at high resolution.
  const buf = await sharp(Buffer.from(fishSvg), { density }).png().toBuffer();
  return sharp(buf).trim({ threshold: 1 }).png().toBuffer();
}

async function maxRadiusAt(fish, size, canvas) {
  // Furthest opaque pixel from the canvas centre when the fish is resized to `size` and centred.
  const placed = await sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(fish).resize(size, size, { fit: "inside" }).toBuffer(), gravity: "center" }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { data, info } = placed;
  let max = 0;
  for (let y = 0; y < info.height; y++)
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] < 24) continue;
      max = Math.max(max, Math.hypot(x + 0.5 - canvas / 2, y + 0.5 - canvas / 2));
    }
  return max;
}

async function fitInCircle(fish, canvas, radius) {
  let lo = 100, hi = canvas;
  while (hi - lo > 2) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await maxRadiusAt(fish, mid, canvas)) <= radius) lo = mid;
    else hi = mid;
  }
  return lo;
}

async function onWhite(fish, canvas, margin, out, { alpha = true } = {}) {
  const inner = Math.round(canvas * (1 - 2 * margin));
  let img = sharp({ create: { width: canvas, height: canvas, channels: 4, background: "#FFFFFF" } }).composite([
    { input: await sharp(fish).resize(inner, inner, { fit: "inside" }).toBuffer(), gravity: "center" },
  ]);
  if (!alpha) img = img.flatten({ background: "#FFFFFF" }).removeAlpha();
  await img.png({ compressionLevel: 9 }).toFile(out);
}

async function onClear(fish, canvas, size, out) {
  await sharp({ create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: await sharp(fish).resize(size, size, { fit: "inside" }).toBuffer(), gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(out);
}

async function monochromeFrom(fish) {
  // Keep only the blue line art: white details (eye, fin, belly) become holes, so a themed
  // icon keeps the fish's features instead of a solid blob.
  const { data, info } = await sharp(fish).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], a = data[i + 3];
    const blueness = Math.max(0, Math.min(1, (255 - r) / 255));
    out[i] = 255; out[i + 1] = 255; out[i + 2] = 255;
    out[i + 3] = Math.round(a * blueness);
  }
  return sharp(out, { raw: info }).png().toBuffer();
}

(async () => {
  const img = (p) => path.join(repo, p);
  const fish = await rasterFish();

  // App icon (iOS and the legacy Android icon): white tile, about 11% margin.
  await onWhite(fish, 1024, 0.11, img("assets/images/icon.png"), { alpha: false });

  // Android adaptive icon: 108 dp canvas, 66 dp safe circle => radius 313 px at 1024. Keep 300.
  const size = await fitInCircle(fish, 1024, 300);
  await onClear(fish, 1024, size, img("assets/images/android-icon-foreground.png"));
  const mono = await monochromeFrom(fish);
  await onClear(mono, 1024, size, img("assets/images/android-icon-monochrome.png"));
  console.log("adaptive fish size", size, "max radius", Math.round(await maxRadiusAt(fish, size, 1024)));

  // Favicons: the Expo web favicon (48), and the static site's /favicon.png (64) and apple icon (180).
  await onWhite(fish, 48, 0.04, img("assets/images/favicon.png"));
  await onWhite(fish, 64, 0.04, img("site/favicon.png"));
  await onWhite(fish, 180, 0.1, img("site/apple-touch-icon.png"), { alpha: false });

  // The legal pages' mascot (site/img), transparent.
  await onClear(fish, 320, 304, img("site/img/kobby.png"));
  await sharp(img("site/img/kobby.png")).webp({ quality: 90 }).toFile(img("site/img/kobby.webp"));
})();
