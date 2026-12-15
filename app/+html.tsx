import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

// Web only: the HTML shell for every page. viewport-fit=cover lets the safe-area insets reach
// the page on phones with a notch, so the header is not drawn under the status bar.
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover"
        />
        <meta name="theme-color" content="#F6F7F9" />
        <ScrollViewStyleReset />
        <style>{`html, body { background-color: #F6F7F9; color: #1C1F24; font-family: "TASAText-Regular", ui-sans-serif, system-ui, sans-serif; }`}</style>
      </head>
      <body>{children}</body>
    </html>
  );
}
