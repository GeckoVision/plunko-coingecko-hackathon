import { Redirect, type Href } from "expo-router";

import { PLAN_ROUTES } from "@/shared/plan";

// The separate Backtest screen became the profile detail (/profile/[id]) on 9 Dec 2026 evening. This
// route stays so an old or shared link still lands somewhere: it redirects to the profiles.
export default function BacktestRedirect() {
  return <Redirect href={PLAN_ROUTES.plan as Href} />;
}
