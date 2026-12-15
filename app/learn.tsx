import { Redirect, type Href } from "expo-router";

// Learn became the Ask Plunko tab (/ask) on 11 Dec 2026. This route stays so a lesson link, a deep
// link or a bookmark to /learn still lands on the same screen.
export default function LearnRedirect() {
  return <Redirect href={"/ask" as Href} />;
}
