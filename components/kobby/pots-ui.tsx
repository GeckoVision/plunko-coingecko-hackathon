import * as Crypto from "expo-crypto";
import { router, type Href } from "expo-router";
import { useEffect } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { commitmentFailureLog, commitmentFailureMessage } from "@/lib/wallet/commitment-session";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { CommitmentError, commitmentNonce } from "@/shared/commitment";
import type { Tr } from "@/shared/i18n/catalog";
import { formatAmount } from "@/shared/i18n/format";
import { PotError, buildJoinMessage, buildLeaveMessage, potErrorLine, type PotTerms } from "@/shared/pots";
import { getBase58Decoder } from "@solana/kit";

import { useCommitmentSigner } from "./commitment-signer";

const base58 = getBase58Decoder();

export function usePotsEnabled(): boolean {
  const config = trpc.kobby.potsConfig.useQuery(undefined, { staleTime: 10 * 60_000, retry: 1 });
  return config.data?.enabled === true;
}

/** The pot as this phone sees it: the viewer is the connected wallet, when there is one. */
export function usePot(id: string | null) {
  const wallet = useWallet();
  const viewer = wallet.connected && wallet.address ? wallet.address : undefined;
  return trpc.kobby.potStatus.useQuery({ id: id ?? "", ...(viewer ? { viewer } : {}) }, { enabled: Boolean(id), staleTime: 60_000, refetchInterval: 60_000, retry: 1 });
}

/** A plain line for a failed join, leave or create: the server's own refusal, or what the wallet did. */
export function potFailureLine(error: unknown, t?: Tr): string {
  const data = (error as { data?: { code?: string } } | null)?.data;
  if (data?.code === "BAD_REQUEST" && error instanceof Error) return potErrorLine(error.message, t);
  if (error instanceof PotError || error instanceof CommitmentError) return potErrorLine(error.message, t);
  console.warn(commitmentFailureLog(error));
  return commitmentFailureMessage(error, false);
}

/**
 * Signs the join or leave text in one wallet session (the commitment's signer: a message, never a
 * transaction) and returns what the server checks. The text is rebuilt on the server byte for byte.
 */
export function usePotSigner() {
  const signer = useCommitmentSigner();
  return {
    available: signer.available,
    mayAskWhichWallet: signer.mayAskWhichWallet,
    address: signer.address,
    async signJoin(pot: PotTerms, memberName: string) {
      const nonce = commitmentNonce(Crypto.getRandomBytes(16));
      const date = new Date();
      const signed = await signer.sign((address) => buildJoinMessage({ pot, memberName, address, date, nonce }));
      return { pot, memberName, address: signed.address, date: date.toISOString(), nonce, signature: base58.decode(signed.signature) };
    },
    async signLeave(potId: string) {
      const nonce = commitmentNonce(Crypto.getRandomBytes(16));
      const date = new Date();
      const signed = await signer.sign((address) => buildLeaveMessage({ potId, address, date, nonce }));
      return { potId, address: signed.address, date: date.toISOString(), nonce, signature: base58.decode(signed.signature) };
    },
  };
}

export function PotBar({ progress, height = 10 }: { progress: number; height?: number }) {
  const pct = Math.max(0, Math.min(1, progress));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={{ height, borderRadius: height, backgroundColor: K.surface2, overflow: "hidden" }}
    >
      <View style={{ width: `${Math.max(pct > 0 ? 3 : 0, pct * 100)}%`, height, borderRadius: height, backgroundColor: K.accent }} />
    </View>
  );
}

function PotRow({ id }: { id: string }) {
  const { removePot } = useKobby();
  const t = useT();
  const words = t.copy.moneyMove.pots;
  const usd = (value: number) => formatAmount(value, "USD", t.locale);
  const pot = usePot(id);
  // A pot that no longer exists (its last member left) comes off this phone.
  useEffect(() => {
    if (pot.isSuccess && pot.data === null) removePot(id);
  }, [id, pot.data, pot.isSuccess, removePot]);
  const view = pot.data;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={view ? words.rowA11y(view.name, Math.round(view.progress * 100)) : words.rowFallback}
      onPress={() => router.push(`/pot/${id}` as Href)}
      style={{ minHeight: 56, paddingVertical: 10, gap: 6 }}
    >
      <View className="flex-row items-center justify-between">
        <Text className="font-sans text-[15px] font-semibold text-foreground">{view?.name ?? (pot.isError ? words.rowError : words.reading)}</Text>
        <Text className="font-sans text-[13px] text-muted">
          {view ? words.ofTarget(usd(view.totalUsd), usd(view.targetUsd)) : ""}
        </Text>
      </View>
      <PotBar progress={view?.progress ?? 0} height={8} />
      {view ? <Text className="font-sans text-xs text-muted">{view.members.length === 1 ? words.justYou : words.people(view.members.length)}</Text> : null}
    </Pressable>
  );
}

/** The Goal tab's card: the pots on this phone, then start and join. Hidden while the switch is off. */
export function SharedPotsCard() {
  const { state } = useKobby();
  const POT_COPY = useT().copy.moneyMove.pots;
  const enabled = usePotsEnabled();
  if (!enabled) return null;
  return (
    <Card className="gap-3">
      <Eyebrow>{POT_COPY.cardTitle}</Eyebrow>
      {state.pots.length === 0 ? <Text className="font-sans text-[13px] leading-5 text-foreground">{POT_COPY.cardEmpty}</Text> : null}
      {state.pots.map((id) => (
        <PotRow key={id} id={id} />
      ))}
      <Button label={POT_COPY.start} icon="people-outline" variant="secondary" onPress={() => router.push("/pot/new" as Href)} />
      <Pressable accessibilityRole="link" onPress={() => router.push("/pot/join" as Href)} style={{ minHeight: 44, justifyContent: "center" }}>
        <Text className="font-sans text-[13px] font-semibold text-primary underline">{POT_COPY.join}</Text>
      </Pressable>
    </Card>
  );
}
