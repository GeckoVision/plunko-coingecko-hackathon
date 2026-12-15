// Sign's lighter cards (9 Dec 2026): the wallet's balances as soon as it connects, the "$1 to try"
// choice and "What your wallet will ask". They inform before anything is prepared; the review
// before signing, the queue tick and every guard are untouched. Words and rules live in
// shared/sign-preview.ts. No fish here: attention belongs to the numbers.
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";

import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Card, Eyebrow, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { readWalletFunds, rpcFunds } from "@/lib/wallet/device-reads";
import { balanceLines, type ApprovalPreview } from "@/shared/sign-preview";
import { BALANCE_REFRESH } from "@/lib/data/balance-refresh";

/**
 * SOL and USDC in the connected wallet, read on this phone (the same read, and the same cache, as
 * Track), and what is missing for this step. Shown before "Prepare", so a short wallet is no
 * surprise inside the review.
 */
export function WalletBalances({ owner, needUsd, needSol }: { owner: string; needUsd: number; needSol: number }) {
  const t = useT();
  const SIGN_COPY = t.copy.sign;
  const funds = useQuery({
    queryKey: ["track-funds", owner],
    queryFn: () => readWalletFunds(rpcFunds, owner),
    ...BALANCE_REFRESH,
    retry: 1,
  });
  const lines = funds.data ? balanceLines({ usdcAtomic: funds.data.usdcAtomic, lamports: funds.data.lamports, needUsd, needSol }, t) : null;
  return (
    <View className="rounded-2xl border border-border p-4" accessibilityLiveRegion="polite">
      <Eyebrow>{SIGN_COPY.inWallet}</Eyebrow>
      {funds.isPending ? (
        <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{SIGN_COPY.balancesReading}</Text>
      ) : !lines ? (
        <Text className="font-sans mt-1 text-[13px] leading-5" style={{ color: K.watch }}>
          {SIGN_COPY.balancesFailed}
        </Text>
      ) : (
        <>
          <Text className="font-sans mt-1 text-[15px] font-semibold leading-6 text-foreground">{lines.holds}</Text>
          {lines.short.length === 0 ? (
            <Text className="font-sans mt-1 text-[13px] leading-5 text-muted">{SIGN_COPY.balancesEnough}</Text>
          ) : (
            lines.short.map((line) => (
              <Text key={line} className="font-sans mt-1 text-[13px] leading-5" style={{ color: K.watch }}>
                {line}
              </Text>
            ))
          )}
        </>
      )}
    </View>
  );
}

function Choice({ title, sub, selected, onPress }: { title: string; sub: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      accessibilityLabel={`${title}. ${sub}`}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-xl border p-3"
      style={{ minHeight: 48, borderColor: selected ? K.accent : K.border, backgroundColor: selected ? K.accentSoft : K.surface }}
    >
      <Ionicons name={selected ? "radio-button-on" : "radio-button-off"} size={22} color={selected ? K.accentText : K.secondary} />
      <View className="flex-1">
        <Text className="font-sans text-[15px] font-semibold text-foreground">{title}</Text>
        <Text className="font-sans mt-0.5 text-[13px] leading-5 text-muted">{sub}</Text>
      </View>
    </Pressable>
  );
}

/** "$1 to try" or the full first step. The screen shows it only while the vault switch is on. */
export function FirstStepChoice({ trial, fullSub, onChoose }: { trial: boolean; fullSub: string; onChoose: (choice: "trial" | "full") => void }) {
  const SIGN_COPY = useT().copy.sign;
  return (
    <View accessibilityRole="radiogroup" className="mb-4 gap-2">
      <Choice title={SIGN_COPY.trialTitle} sub={SIGN_COPY.trialSub} selected={trial} onPress={() => onChoose("trial")} />
      <Choice title={SIGN_COPY.fullTitle} sub={fullSub} selected={!trial} onPress={() => onChoose("full")} />
    </View>
  );
}

/**
 * "What your wallet will ask": each approval that follows, numbered, with its amount and where
 * it goes. Never behind Details: it is the amount and the destination, before the user taps.
 */
export function ApprovalPreviewCard({ preview }: { preview: ApprovalPreview }) {
  const copy = useT().copy;
  const SIGN_COPY = copy.sign;
  return (
    <Card>
      <Eyebrow>{SIGN_COPY.previewTitle}</Eyebrow>
      <Text className="font-sans mt-2 text-[15px] font-semibold leading-6 text-foreground">{preview.headline}</Text>
      {preview.items.map((item) => (
        <View key={item.count} className="mt-3 flex-row items-start gap-3">
          <Ionicons name={item.moves ? "arrow-forward-circle-outline" : "create-outline"} size={18} color={K.accentText} style={{ marginTop: 2 }} />
          <View className="flex-1">
            <Text className="font-mono text-[11px] uppercase text-muted" style={{ letterSpacing: 1 }}>
              {item.count}
            </Text>
            <Text className="font-sans text-[13px] leading-5 text-foreground">{item.line}</Text>
          </View>
        </View>
      ))}
      {preview.notes.map((note) => (
        <Text key={note} className="font-sans mt-3 text-[13px] leading-5 text-muted">
          {note}
        </Text>
      ))}
      <View className="mt-3">
        <AdvancedDisclosure title={copy.onboarding.details}>
          {preview.details.map((line) => (
            <Text key={line} className="font-sans text-xs leading-5 text-muted">
              {line}
            </Text>
          ))}
        </AdvancedDisclosure>
      </View>
    </Card>
  );
}
