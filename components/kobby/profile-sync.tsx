import * as Crypto from "expo-crypto";
import { router, usePathname } from "expo-router";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AppState, Text, View } from "react-native";
import { getBase58Decoder } from "@solana/kit";

import { Button, Card, K } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { isPreviewSession, isSessionValid, useSession } from "@/lib/state/session";
import { sessionStorage } from "@/lib/state/session-storage";
import { clearProfileToken, type ProfileApi } from "@/lib/state/profile-sync";
import { createProfileSync, type ProfileSyncStatus } from "@/lib/state/profile-sync-controller";
import { trpc } from "@/lib/trpc";
import { commitmentNonce } from "@/shared/commitment";

import { useCommitmentSigner } from "./commitment-signer";

export type { ProfileSyncStatus } from "@/lib/state/profile-sync-controller";

const base58 = getBase58Decoder();

interface ProfileSyncValue {
  status: ProfileSyncStatus;
  /** True while sign-in should wait before sending a not-onboarded saver to onboarding. */
  holdGate: boolean;
  /** Signs once (a wallet app may prompt) and opens the saved plan. */
  signNow: () => Promise<void>;
  decline: () => void;
  /** Deletes the server copy, for "Delete my data". Never throws. */
  erase: () => Promise<void>;
}

const Ctx = createContext<ProfileSyncValue | null>(null);

/**
 * The saver's plan follows their wallet (12 Dec 2026). After sign-in the plan is read from the
 * server and merged (lib/state/profile-merge.ts); every change is saved 2 s later, silently, and
 * retried when offline. A Google, Apple or email saver signs with the Plunko account without a
 * prompt, as soon as it can sign; a wallet-app saver is asked once. The preview stays on the
 * device. The rules live in lib/state/profile-sync-controller.ts; this wires them to React.
 */
export function ProfileSyncProvider({ children }: { children: ReactNode }) {
  const { state, ready, adopt } = useKobby();
  const { session, ready: sessionReady, registerSignOut } = useSession();
  const signer = useCommitmentSigner();
  const utils = trpc.useUtils();
  const pathname = usePathname();
  const [status, setStatus] = useState<ProfileSyncStatus>("off");

  const live = isSessionValid(session) && !isPreviewSession(session);
  const address = live ? (session?.address ?? null) : null;

  // The controller is made once; it reads the latest render through `latest` after it awaits. The
  // box lives inside the initializer, not in a ref, so nothing reads it while React renders; the
  // effect below hands it each render's values, as `latest.current = ...` did.
  const [{ sync, setLatest }] = useState(() => {
    let latest = { state, signer, pathname, adopt, utils };
    const api: ProfileApi = {
      session: (input) => latest.utils.client.kobby.profileSession.mutate(input),
      get: (value) => latest.utils.client.kobby.profileGet.mutate({ token: value }),
      put: (value, synced, updatedAt) => latest.utils.client.kobby.profilePut.mutate({ token: value, state: synced, updatedAt }),
      remove: (value) => latest.utils.client.kobby.profileDelete.mutate({ token: value }),
    };
    const controller = createProfileSync({
      storage: sessionStorage,
      api,
      sign: async (build) => {
        const signed = await latest.signer.sign(build);
        return { address: signed.address, signature: base58.decode(signed.signature) };
      },
      nonce: () => commitmentNonce(Crypto.getRandomBytes(16)),
      getState: () => latest.state,
      adopt: (next) => latest.adopt(next),
      onStatus: setStatus,
      // Onboarding may have opened before the plan arrived: the saver goes to their goal instead.
      onAdopted: () => {
        if (latest.pathname.startsWith("/onboarding")) router.replace("/");
      },
    });
    return {
      sync: controller,
      setLatest: (next: typeof latest) => {
        latest = next;
      },
    };
  });
  useEffect(() => {
    setLatest({ state, signer, pathname, adopt, utils });
  });

  useEffect(() => () => sync.dispose(), [sync]);

  // A restored session's Plunko account can sign only a moment after mount: `available` turning
  // true runs the open again (12 Dec 2026).
  useEffect(() => {
    sync.update({ ready: ready && sessionReady, address, signedBy: signer.signedBy, available: signer.available });
  }, [sync, ready, sessionReady, address, signer.signedBy, signer.available]);

  useEffect(() => {
    sync.stateChanged();
  }, [sync, status, state.updatedAt]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") sync.foreground();
    });
    return () => subscription.remove();
  }, [sync]);

  useEffect(() => registerSignOut(() => clearProfileToken(sessionStorage)), [registerSignOut]);

  const shown: ProfileSyncStatus = address ? status : "off";
  const holdGate = !state.onboarded && (shown === "checking" || shown === "ask");
  const value = useMemo<ProfileSyncValue>(
    () => ({ status: shown, holdGate, signNow: sync.signNow, decline: sync.decline, erase: sync.erase }),
    [shown, holdGate, sync],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProfileSync(): ProfileSyncValue {
  const value = useContext(Ctx);
  if (!value) throw new Error("useProfileSync must be used inside ProfileSyncProvider");
  return value;
}

/** Asked once after a wallet-app sign-in on a device with no plan yet, before onboarding starts. */
export function ProfileSyncPrompt() {
  const { status, signNow, decline } = useProfileSync();
  const { state } = useKobby();
  const copy = useCopy().profileSync;
  if (status !== "ask" || state.onboarded) return null;
  return (
    <View style={{ position: "absolute", left: 16, right: 16, bottom: 32 }} accessibilityLiveRegion="polite">
      <Card className="gap-3" style={{ borderColor: K.accent }}>
        <Text className="font-sans text-sm leading-5 text-foreground">{copy.ask}</Text>
        <Button label={copy.sign} onPress={() => void signNow()} />
        <Button label={copy.later} variant="ghost" onPress={decline} />
      </Card>
    </View>
  );
}

/** The Me tab's line: saved under the wallet, or the one signature that turns it on. */
export function ProfileSyncCard() {
  const { status, signNow } = useProfileSync();
  const copy = useCopy().profileSync;
  if (status === "off" || status === "checking") return null;
  if (status === "on") return <Text className="font-sans text-[13px] leading-5 text-muted">{copy.on}</Text>;
  return (
    <View className="gap-2">
      <Text className="font-sans text-[13px] leading-5 text-foreground">{status === "failed" ? copy.failed : copy.ask}</Text>
      <Button label={copy.sign} variant="secondary" onPress={() => void signNow()} />
    </View>
  );
}
