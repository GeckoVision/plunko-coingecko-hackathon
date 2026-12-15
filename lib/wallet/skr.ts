import { resolveSkrDomain } from "@solana-mobile/skr-domain";

import type { SkrResolver } from "@/shared/skr";
import { phoneRpc } from "./device-reads";

/** .skr names live on mainnet; the phone asks its own mainnet RPC, as for every other read. */
export const phoneSkrResolver: SkrResolver = async (name) => {
  const found = await resolveSkrDomain(phoneRpc(), name);
  return found ? String(found.owner) : null;
};
