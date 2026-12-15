import { router, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { AmountField, parseAmount } from "@/components/kobby/buy-ui";
import { ErrorNote } from "@/components/kobby/plan-ui";
import { BackButton, Button, K } from "@/components/kobby/ui";
import { VaultReview } from "@/components/kobby/vault-review";
import { ScreenContainer } from "@/components/screen-container";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { trpc } from "@/lib/trpc";
import { useVaultWithdraw } from "@/lib/wallet/use-vault-withdraw";
import { useWallet } from "@/lib/wallet/wallet-provider";
import { formatAmount, formatMoney } from "@/shared/i18n/format";
import { plainError } from "@/shared/plain-error";
import { TAKE_OUT_ROUTES, arrivesLine, beforeDateCard, takeOutAsk, takeOutEstimate, type TakeOutChoice } from "@/shared/take-out";
import { earningsFeeLine } from "@/shared/trust-copy";
import { KAMINO_VAULTS, isVaultOff, queueWarningLine, vaultRefusalLine, type VaultPart } from "@/shared/vault";

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      className="rounded-full border px-4"
      style={{ minHeight: 40, justifyContent: "center", backgroundColor: selected ? K.text : K.surface, borderColor: selected ? K.text : K.border }}
    >
      <Text className="font-sans text-[13px] font-semibold" style={{ color: selected ? K.surface : K.text }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The amount, the before-the-date card, what arrives, and the existing prepare -> review -> sign path. */
function TakeOutForm({ owner, part, heldUsd }: { owner: string; part: VaultPart; heldUsd: number }) {
  const { state } = useKobby();
  const t = useT();
  const words = t.copy.moneyMove.takeOut;
  const vault = KAMINO_VAULTS[part];
  const instant = trpc.kobby.vaultInstant.useQuery({ part }, { enabled: vault.queueWarning === true, staleTime: 60_000, retry: 1 });
  const withdraw = useVaultWithdraw(owner, part);
  const { prepare, request } = withdraw;
  const [choice, setChoice] = useState<TakeOutChoice>("all");
  const [text, setText] = useState("");
  const asked = takeOutAsk({ choice, typed: parseAmount(text), heldUsd }, t);
  // Kamino's record of what was put in and earned: the same read the server charges the fee from.
  const pnl = trpc.kobby.vaultPnl.useQuery({ owner, part }, { staleTime: 60_000, retry: 1 });
  // Not read yet: no estimate, so the first figure shown is never one without the fee.
  const estimate = asked.ok && !pnl.isPending ? takeOutEstimate({ askedUsd: asked.usd, heldUsd, record: pnl.data?.ok ? pnl.data : null }) : null;
  const usdText = (value: number) => formatMoney(value, "USD", t.locale, { decimals: value > 0 && value < 0.01 ? 4 : 2 });
  const card = beforeDateCard({ goalBy: state.goalBy, now: new Date(), part }, t);

  const go = () => {
    if (!asked.ok) return;
    withdraw.ask(asked.all ? { all: true } : { amountUsd: asked.usd });
  };
  const prepared = prepare.data;
  const failure = prepare.error ? plainError("prepare the withdrawal", prepare.error, { beforeSend: true, tr: t }) : null;
  const queueLine = vault.queueWarning ? queueWarningLine(instant.data?.ok ? { instantUsd: instant.data.instantUsd, tvlUsd: instant.data.tvlUsd } : null) : null;

  return (
    <View className="gap-4">
      <View className="flex-row gap-2" accessibilityRole="radiogroup">
        <Chip label={words.allOfIt} selected={choice === "all"} onPress={() => setChoice("all")} />
        <Chip label={words.partOfIt} selected={choice === "part"} onPress={() => setChoice("part")} />
      </View>
      {choice === "all" ? (
        <View className="rounded-xl border p-4" style={{ borderColor: K.border, backgroundColor: K.surface }}>
          <Text className="font-sans text-[13px] text-muted">{words.howMuch}</Text>
          <Text className="font-display mt-1 text-[24px] leading-[30px] text-foreground">{formatAmount(heldUsd, "USD", t.locale)}</Text>
        </View>
      ) : (
        <AmountField label={words.howMuch} value={text} onChange={setText} unit="USD" hint={words.inVaultNow(formatAmount(heldUsd, "USD", t.locale), vault.name)} />
      )}
      {!asked.ok && asked.problem ? <Text className="font-sans text-[13px] leading-5" style={{ color: K.watch }}>{asked.problem}</Text> : null}

      {card ? (
        <View className="gap-1 rounded-xl border p-4" style={{ borderColor: K.border, backgroundColor: K.surface }}>
          <Text className="font-sans text-[15px] font-semibold leading-6 text-foreground">{card.heading}</Text>
          {card.bullets.map((line) => (
            <Text key={line} className="font-sans text-[14px] leading-6 text-foreground">
              • {line}
            </Text>
          ))}
        </View>
      ) : null}
      {queueLine ? (
        <View className="rounded-xl p-4" style={{ backgroundColor: K.watchSoft }}>
          <Text className="font-sans text-[13px] leading-5" style={{ color: K.watch }} accessibilityLiveRegion="polite">
            {queueLine} {words.onlyNow}
          </Text>
        </View>
      ) : null}

      <View>
        <View className="flex-row items-center justify-between border-b py-3" style={{ borderColor: K.border }}>
          <Text className="font-sans text-[14px] text-muted">{words.comesBackTo}</Text>
          <Text className="font-sans text-[14px] font-semibold text-foreground">{words.comesBack}</Text>
        </View>
        {estimate ? (
          <Text className="font-sans mt-2 text-[13px] leading-5 text-muted">
            {arrivesLine(estimate.arrivesUsd, t)}. {estimate.feeUsd > 0 ? `${earningsFeeLine(usdText(estimate.feeUsd), t)}. ` : ""}
            {words.exactBefore}
          </Text>
        ) : null}
      </View>

      <View className="gap-2">
        <Button label={words.takeItOut} onPress={go} loading={prepare.isPending} disabled={!asked.ok || prepare.isPending} />
        <Text className="font-sans text-[12px] leading-4 text-muted">{words.walletLine}</Text>
      </View>

      {failure ? <ErrorNote line={failure.line} detail={failure.detail} onRetry={withdraw.again} /> : null}
      {prepared && !prepared.ok ? <ErrorNote line={vaultRefusalLine("withdraw", prepared.reason)} tone={isVaultOff(prepared.reason) ? "watch" : "error"} /> : null}
      {prepared?.ok && request ? (
        <VaultReview
          request={request}
          prepared={prepared}
          onReprepare={withdraw.again}
          onLanded={withdraw.onLanded}
          onVerified={(signatures) => {
            const { usd } = withdraw.onVerified(signatures);
            router.replace({ pathname: TAKE_OUT_ROUTES.done, params: usd !== null ? { usd: usd.toFixed(2) } : {} } as Href);
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * "Take money out" (Figma 7a): any time, from the Goal home. The money comes back to the saver's
 * wallet as USDC; before the goal's date the screen says plainly what that means. One vault at a
 * time; with money in both, the saver picks which.
 */
export default function TakeOutScreen() {
  const wallet = useWallet();
  const t = useT();
  const words = t.copy.moneyMove.takeOut;
  const owner = wallet.connected ? wallet.address : null;
  const steady = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "steady" }, { enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const higher = trpc.kobby.vaultPosition.useQuery({ owner: owner ?? "", part: "higher" }, { enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const held: { part: VaultPart; usd: number }[] = [];
  if (steady.data?.ok && BigInt(steady.data.shares) > 0n) held.push({ part: "steady", usd: steady.data.valueUsd });
  if (higher.data?.ok && BigInt(higher.data.shares) > 0n) held.push({ part: "higher", usd: higher.data.valueUsd });
  const [picked, setPicked] = useState<VaultPart | null>(null);
  const current = held.find((h) => h.part === picked) ?? held[0] ?? null;
  const reading = Boolean(owner) && (steady.isPending || higher.isPending);
  const readError = steady.isError ? steady.error : higher.isError ? higher.error : null;

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <View className="flex-row items-center gap-2">
          <BackButton fallback="/" />
          <Text accessibilityRole="header" className="font-display text-[22px] leading-[28px] text-foreground">
            {words.title}
          </Text>
        </View>

        {!owner ? (
          <View className="gap-3">
            <Text className="font-sans text-[15px] leading-6 text-foreground">{words.connectFirst}</Text>
            {wallet.mode === "wallet" ? <Button label={words.connectButton} variant="secondary" icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} /> : null}
          </View>
        ) : reading ? (
          <Text className="font-sans text-[15px] text-muted">{words.readingVaults}</Text>
        ) : readError ? (
          <ErrorNote line={plainError("read your vault savings", readError, { tr: t }).line} detail={readError.message} onRetry={() => void Promise.all([steady.refetch(), higher.refetch()])} />
        ) : !current ? (
          <View className="gap-3">
            <Text className="font-sans text-[15px] leading-6 text-foreground">{words.nothingInVaults}</Text>
            <Button label={words.sendMoney} variant="secondary" onPress={() => router.push("/money/send" as Href)} />
          </View>
        ) : (
          <>
            {held.length > 1 ? (
              <View className="gap-2">
                <Text className="font-sans text-[13px] text-muted">{words.fromWhich}</Text>
                <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
                  {held.map((h) => (
                    <Chip key={h.part} label={`${KAMINO_VAULTS[h.part].name} · ${formatAmount(h.usd, "USD", t.locale)}`} selected={current.part === h.part} onPress={() => setPicked(h.part)} />
                  ))}
                </View>
              </View>
            ) : null}
            <TakeOutForm key={current.part} owner={owner} part={current.part} heldUsd={current.usd} />
          </>
        )}
      </ScrollView>
    </ScreenContainer>
  );
}
