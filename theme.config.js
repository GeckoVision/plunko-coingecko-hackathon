// Plunko design system. Founder rulings: 9 Dec 2026, the pufferfish blue replaces the orange;
// 11 Dec 2026, "go with light": the app moves from dark-only to a light theme, matching the Figma
// wireframes (file q0pZraY8fVxlcOCbWd9qi2): white ground, ink text, blue = the saver's own money,
// amber = a warning. Cold gray plus one blue, #0062FF, the exact fill of the logo
// (assets/images/source/plunko-favicon.svg). Status differs by lightness within blue/gray; the
// one status hue is amber (`warning`, "needs a look"), and `error` is for destructive actions and
// failures. Light and dark carry the same values on purpose: the app is light-only for now; a
// dark mode can come back later as real `dark` values here.
//
// Contrast on background #F6F7F9 / surface #FFFFFF / surface2 #F0F2F5 / accentSoft #E8F0FF
// (tests/trust-copy.test.ts):
// - foreground #1C1F24: 15.4 / 16.5 / 14.7 / 14.4.
// - muted #5B6270: 5.7 / 6.1 / 5.5 / 5.4. Secondary text.
// - primary #0052D6: 6.2 / 6.6 / 5.9 / 5.8. Blue TEXT and links, the big number.
// - warning #8A4B00: 6.4 / 6.8 / 6.1 / 5.9. error #B42318: 6.1 / 6.6 / 5.9 / 5.7.
// - accent #0062FF: 4.7 / 5.0 / 4.5 / 4.4. Fills, icons, borders and large display text; it dips
//   under 4.5:1 on surface2 and accentSoft, so body-size blue words use `primary`. White text on
//   an accent fill is 5.0:1 (onAccent in components/kobby/ui.tsx).
// `dim` is about 2.2:1: decorative only (rules, disabled marks), never text.

/** @type {const} */
const palette = {
  /** Brand accent, the logo's blue: fills with white text (5.0:1), borders, icons, large display text. */
  accent: "#0062FF",
  /** Blue for TEXT and links: a deeper blue with room on every light surface. */
  primary: "#0052D6",
  background: "#F6F7F9",
  surface: "#FFFFFF",
  surface2: "#F0F2F5",
  /** Ink, the wireframes' text colour. */
  foreground: "#1C1F24",
  /** Secondary text. Body hints, captions. */
  muted: "#5B6270",
  dim: "#A3A9B4",
  border: "#E3E6EB",
  /** A soft blue fill for selected and info states (Figma's "Who can freeze this?" card), and its border. */
  accentSoft: "#E8F0FF",
  accentLine: "#B9D0FF",
  /** Status: good = dark cool gray, watch = dark amber (the one status hue), unknown = muted gray. */
  success: "#3F4652",
  warning: "#8A4B00",
  error: "#B42318",
};

const themeColors = Object.fromEntries(
  Object.entries(palette).map(([name, value]) => [name, { light: value, dark: value }]),
);

module.exports = { themeColors, palette };
