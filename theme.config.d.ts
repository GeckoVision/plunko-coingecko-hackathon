type TokenName =
  | "accent"
  | "primary"
  | "background"
  | "surface"
  | "surface2"
  | "foreground"
  | "muted"
  | "dim"
  | "border"
  | "accentSoft"
  | "accentLine"
  | "success"
  | "warning"
  | "error";

export const palette: Record<TokenName, string>;
export const themeColors: Record<TokenName, { light: string; dark: string }>;

declare const themeConfig: {
  themeColors: typeof themeColors;
  palette: typeof palette;
};

export default themeConfig;
