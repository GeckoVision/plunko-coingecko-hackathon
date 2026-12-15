import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Text, View } from "react-native";

import { Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { useSession } from "@/lib/state/session";
import { trpc } from "@/lib/trpc";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { commitmentNonce } from "@/shared/commitment";
import type { Tr } from "@/shared/i18n/catalog";
import {
  ONCHAIN_BADGES,
  ONCHAIN_BADGE_KINDS,
  badgeExplorerUrl,
  badgeRequestRecord,
  badgeRowLine,
  badgeRowState,
  buildBadgeRequestMessage,
  type BadgeCluster,
  type BadgeRowState,
  type BadgeStatusRow,
  type OnchainBadgeKind,
} from "@/shared/onchain-badges";

import { useStoredCommitment } from "@/lib/data/use-stored-commitment";

import { useCommitmentSigner } from "./commitment-signer";

/** What the phone knows about a row that the server's status has not caught up with yet. */
type Local = { state: BadgeRowState; note?: string; asset?: string; signature?: string };

/** How long "We sent it" waits for the badge to show before the row offers the action again. */
const PENDING_GIVE_UP_MS = 120_000;
const PENDING_POLL_MS = 5_000;

function BadgeRow({
  kind,
  state,
  note,
  wallet,
  asset,
  signature,
  cluster,
  canSign,
  onMint,
  t,
}: {
  t: Tr;
  kind: OnchainBadgeKind;
  state: BadgeRowState;
  note?: string;
  wallet: string;
  asset?: string;
  signature?: string;
  cluster: BadgeCluster;
  canSign: boolean;
  onMint: () => void;
}) {
  const ONCHAIN_BADGE_COPY = t.copy.home.badges;
  const name = ONCHAIN_BADGE_COPY.names[kind];
  const minted = state === "minted";
  const busy = state === "signing" || state === "minting";
  const line = minted ? `${ONCHAIN_BADGE_COPY.minted} ${shortWallet(wallet)}` : (note ?? badgeRowLine(kind, state, t));
  const tone = state === "failed" ? K.destructive : state === "paused" ? K.watch : minted ? K.good : K.secondary;
  return (
    <View className="gap-3 border-t border-border pt-3">
      <View className="flex-row items-center gap-3" accessible accessibilityLabel={`${name}. ${line}`}>
        <Ionicons name={minted ? "ribbon" : state === "locked" ? "lock-closed-outline" : "ribbon-outline"} size={32} color={minted ? K.accentText : K.secondary} />
        <View className="flex-1">
          <Text className="text-[15px] font-semibold text-foreground">{name}</Text>
          <Text accessibilityLiveRegion="polite" className="font-sans text-[13px] leading-5" style={{ color: tone }}>
            {line}
          </Text>
        </View>
        {state === "pending" ? <ActivityIndicator color={K.accentText} /> : null}
      </View>
      {state === "eligible" || state === "failed" || busy ? (
        <Button
          label={busy ? badgeRowLine(kind, state, t) : state === "failed" ? ONCHAIN_BADGE_COPY.tryAgain : ONCHAIN_BADGE_COPY.action}
          variant={state === "failed" ? "secondary" : "primary"}
          icon="ribbon-outline"
          loading={busy}
          disabled={!canSign}
          onPress={onMint}
        />
      ) : null}
      {(state === "eligible" || state === "failed") && !canSign ? (
        <Text className="font-sans text-xs text-muted">{ONCHAIN_BADGE_COPY.openInWallet}</Text>
      ) : null}
      {minted && asset ? (
        <Button label={ONCHAIN_BADGE_COPY.seeIt} variant="ghost" icon="open-outline" onPress={() => void Linking.openURL(badgeExplorerUrl({ asset, signature, cluster }))} />
      ) : null}
    </View>
  );
}

/**
 * "Badges you hold on-chain". Plunko's server mints and pays; this wallet only signs a short
 * request text. `variant="track"` is the entry right after the goal is signed: it shows nothing
 * until there is a signed goal and badges are on. `refreshKey` changes when the goal is signed.
 */
export function OnchainBadges({ variant = "me", refreshKey = 0 }: { variant?: "me" | "track"; refreshKey?: number }) {
  const wallet = useWallet();
  const t = useT();
  const ONCHAIN_BADGE_COPY = t.copy.home.badges;
  const { session } = useSession();
  const signer = useCommitmentSigner();
  const record = useStoredCommitment(refreshKey);
  const utils = trpc.useUtils();
  const mint = trpc.kobby.badgeMint.useMutation();
  const [local, setLocal] = useState<Partial<Record<OnchainBadgeKind, Local>>>({});

  // The badge goes to the wallet that signed the goal; before that, to the wallet in use.
  const address = record?.address ?? wallet.address ?? session?.address ?? null;
  const waiting = Object.values(local).some((row) => row?.state === "pending");
  const status = trpc.kobby.badgeStatus.useQuery(
    { wallet: address ?? undefined },
    { staleTime: 30_000, retry: 1, refetchInterval: waiting ? PENDING_POLL_MS : false },
  );

  // "We sent it" must not stay forever: when the badge has not shown after two minutes, offer the action again.
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setLocal((rows) => Object.fromEntries(Object.entries(rows).filter(([, row]) => row?.state !== "pending")));
    }, PENDING_GIVE_UP_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  async function onMint(kind: OnchainBadgeKind) {
    if (!record) return;
    const set = (row: Local) => setLocal((rows) => ({ ...rows, [kind]: row }));
    set({ state: "signing" });
    let signed;
    try {
      const nonce = commitmentNonce(Crypto.getRandomBytes(16));
      const date = new Date();
      signed = await signer.sign((signerAddress) => buildBadgeRequestMessage({ kind, wallet: signerAddress, date, nonce }));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      set({ state: "eligible", note: /cancel|declin|reject|dismiss|closed/i.test(message) ? ONCHAIN_BADGE_COPY.cancelled : ONCHAIN_BADGE_COPY.walletCouldntSign });
      return;
    }
    if (signed.address !== record.address) {
      set({ state: "eligible", note: ONCHAIN_BADGE_COPY.otherWallet });
      return;
    }
    set({ state: "minting" });
    try {
      const result = await mint.mutateAsync({ wallet: signed.address, kind, request: badgeRequestRecord(signed), commitment: record });
      if (result.state === "minted") set({ state: "minted", asset: result.asset, signature: result.signature });
      else set({ state: result.state, note: result.reason });
      void utils.kobby.badgeStatus.invalidate();
    } catch {
      // The request may not have reached the server, or its answer was lost: say only what is known.
      set({ state: "pending", note: ONCHAIN_BADGE_COPY.notConfirmed });
      void utils.kobby.badgeStatus.invalidate();
    }
  }

  const data = status.data;
  const track = variant === "track";
  if (track && (!record || !data?.enabled)) return null;

  let body;
  if (status.isPending) {
    body = (
      <View className="flex-row items-center gap-2">
        <ActivityIndicator color={K.accentText} />
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm text-muted">
          {ONCHAIN_BADGE_COPY.reading}
        </Text>
      </View>
    );
  } else if (status.isError || !data) {
    body = (
      <View className="gap-2">
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.watch }}>
          {ONCHAIN_BADGE_COPY.unread}
        </Text>
        <Button label={ONCHAIN_BADGE_COPY.tryAgain} variant="secondary" onPress={() => void status.refetch()} />
      </View>
    );
  } else if (!data.enabled) {
    body = <Text className="font-sans text-sm leading-6 text-muted">{ONCHAIN_BADGE_COPY.comingSoon}</Text>;
  } else if (!address) {
    body = <Text className="font-sans text-sm leading-6 text-muted">{ONCHAIN_BADGE_COPY.noWallet}</Text>;
  } else {
    const rows = new Map<OnchainBadgeKind, BadgeStatusRow>(data.badges.map((row) => [row.kind, row]));
    body = (
      <View className="gap-3">
        <Text className="font-sans text-sm leading-6 text-foreground">{track ? ONCHAIN_BADGE_COPY.trackLead : ONCHAIN_BADGE_COPY.intro}</Text>
        {data.cluster === "devnet" ? (
          <Text className="font-sans text-xs leading-5" style={{ color: K.watch }}>
            {ONCHAIN_BADGE_COPY.devnet}
          </Text>
        ) : null}
        {ONCHAIN_BADGE_KINDS.map((kind) => {
          const server = rows.get(kind);
          const mine = local[kind];
          // The chain wins: once the status read shows the badge, the row is minted.
          const state = server?.state === "minted" ? "minted" : (mine?.state ?? badgeRowState(server?.state ?? "locked", ONCHAIN_BADGES[kind].proof === "commitment" && Boolean(record)));
          return (
            <BadgeRow
              key={kind}
              kind={kind}
              state={state}
              note={state === mine?.state ? mine?.note : undefined}
              wallet={address}
              asset={server?.asset ?? mine?.asset}
              signature={server?.signature ?? mine?.signature}
              cluster={data.cluster}
              canSign={signer.available}
              onMint={() => void onMint(kind)}
              t={t}
            />
          );
        })}
        <Text className="font-sans text-xs leading-5 text-muted">{ONCHAIN_BADGE_COPY.smallPrint}</Text>
      </View>
    );
  }

  return (
    <Card className="gap-3">
      <Eyebrow>{track ? ONCHAIN_BADGE_COPY.trackTitle : ONCHAIN_BADGE_COPY.title}</Eyebrow>
      {body}
    </Card>
  );
}
