import { systemRouter } from "./_core/systemRouter";
import { kobbyRouter } from "./routers/kobby";
import { router } from "./_core/trpc";

export const appRouter = router({
  system: systemRouter,
  kobby: kobbyRouter,
});

export type AppRouter = typeof appRouter;
