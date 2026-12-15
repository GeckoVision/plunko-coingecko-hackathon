import * as Clipboard from "expo-clipboard";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { useMemo, useState } from "react";
import { Linking, Platform, ScrollView, Text, TextInput, View } from "react-native";

import { RelayPreviewBlock } from "@/components/kobby/relay-preview";
import { AdvancedDisclosure, CoinGeckoAttribution } from "@/components/kobby/trust";
import { BackButton, Button, Card, Eyebrow, K } from "@/components/kobby/ui";
import { ScreenContainer } from "@/components/screen-container";
import { FONT } from "@/lib/font-names";
import { useT } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";
import { phoneRpc, readWalletFunds, rpcFunds, rpcLandedTransaction, rpcSimulator } from "@/lib/wallet/device-reads";
import { previewRelaySend, relayPreviewShown, relayWalletNoteShown } from "@/lib/wallet/relay-preview";
import { feeRoute } from "@/shared/fee-route";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { PLUNKO_WALLET_SIGN_SOON } from "@/lib/wallet/wallet-source";
import { trpc } from "@/lib/trpc";
import { useWallet } from "@/lib/wallet/wallet-provider";
import {
  SEND_MAX_USD,
  SEND_MIN_USD,
  buildSendInstructions,
  checkSendMessage,
  formatAtomicUsd,
  sendAtomic,
  sendRefusalLine,
  type SendRequest,
} from "@/shared/send";
import { countryCurrency, formatIn, perDollar, rateCodeFor } from "@/shared/country";
import { formatMoney as formatLocal, formatNumber } from "@/shared/i18n/format";
import { readPayCode } from "@/shared/pay-request";
import { BALANCE_REFRESH, refreshBalances } from "@/lib/data/balance-refresh";
import { readRecipientInput, resolveRecipient, reviewToLines, skrLine } from "@/shared/skr";
import { phoneSkrResolver } from "@/lib/wallet/skr";
import {
  RENT_EXEMPT_LAMPORTS,
  buildSolSendInstructions,
  checkSolSendMessage,
  formatSol,
  formatSolShown,
  solLamports,
  solSendProblem,
  type SolSendRequest,
} from "@/shared/send-sol";

type Asset = "USDC" | "SOL";

const field = {
  minHeight: 48,
  borderWidth: 1,
  borderColor: K.border,
  borderRadius: 8,
  paddingHorizontal: 14,
  color: K.text,
  backgroundColor: K.surface,
  fontFamily: FONT.text,
  fontSize: 16,
} as const;

/**
 * Send USDC from the user's own wallet: the phone builds the two instructions, shows what will
 * move, and the wallet opens only after the guard confirms the compiled message is exactly that.
 * Up to $50 at a time, like every move in Plunko.
 */
export default function SendScreen() {
  const wallet = useWallet();
  const t = useT();
  const words = t.copy.moneyMove.send;
  const owner = wallet.connected ? wallet.address : null;
  // The sign-in wallet sends through Plunko's fee relay; the note shows only while it is off. A
  // wallet app reads it too, for the relay's "Checked on this phone" block on the review.
  const relay = trpc.kobby.relayConfig.useQuery(undefined, { enabled: wallet.source === "plunko" || wallet.source === "wallet-app", staleTime: 60_000, retry: 1 });
  const queryClient = useQueryClient();
  const utils = trpc.useUtils();
  // A code from Scan to pay arrives whole and is read again here, so this screen trusts only what
  // the parser accepts: the address, the amount and the reference keys it will show and sign.
  const params = useLocalSearchParams<{ code?: string }>();
  const scanned = useMemo(() => {
    const read = typeof params.code === "string" ? readPayCode(params.code) : null;
    return read?.ok ? read.request : null;
  }, [params.code]);
  const scanWords = t.copy.moneyMove.scan;
  const [toText, setToText] = useState(() => scanned?.recipient ?? "");
  const [amountText, setAmountText] = useState(() => scanned?.amountText ?? "");
  // The amount in the saver's own currency, at CoinGecko's USDC price now (kobby.usdcRate).
  const { state } = useKobby();
  const local = countryCurrency(state.country);
  const rateCode = rateCodeFor(local);
  const rateQuery = trpc.kobby.usdcRate.useQuery({ vs: rateCode ?? "brl" }, { enabled: rateCode !== null, staleTime: 10 * 60_000, retry: 1 });
  const localPerDollar = local !== "USD" ? perDollar(local, rateQuery.data ?? null) : null;
  // SOL can leave only the sign-in wallet here (Kora pays its fee, so the whole balance can go);
  // a wallet app sends its own SOL.
  const canSendSol = wallet.source === "plunko";
  const [asset, setAsset] = useState<Asset>("USDC");
  const sendingSol = canSendSol && asset === "SOL";
  const [review, setReview] = useState<SendRequest | null>(null);
  const [solReview, setSolReview] = useState<SolSendRequest | null>(null);
  const [reviewName, setReviewName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);

  // An address is used as typed; a .skr name is looked up on mainnet first, and the address it
  // names is what the review shows and what gets signed.
  const recipientInput = readRecipientInput(toText);
  const skrName = recipientInput.kind === "skr" ? recipientInput.name : null;
  const skrLookup = useQuery({
    queryKey: ["skr-resolve", skrName],
    queryFn: () => resolveRecipient(recipientInput, phoneSkrResolver),
    enabled: skrName !== null,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const recipient: string | null =
    recipientInput.kind === "address" ? recipientInput.address : skrName && skrLookup.data?.ok ? skrLookup.data.address : null;
  const recipientName = skrName && skrLookup.data?.ok ? skrName : null;
  const atomic = sendAtomic(amountText);
  // The code's reference keys travel only with the code's own address.
  const references = scanned && recipient === scanned.recipient && scanned.references.length > 0 ? scanned.references : undefined;
  const funds = useQuery({ queryKey: ["track-funds", owner], queryFn: () => readWalletFunds(rpcFunds, owner as string), enabled: Boolean(owner), ...BALANCE_REFRESH, retry: 1 });
  const short = funds.data && atomic !== null && funds.data.usdcAtomic < atomic;
  const lamports = solLamports(amountText);
  // A new wallet must receive at least the rent-exempt minimum; an account that exists holds lamports.
  const recipientLamports = useQuery({
    queryKey: ["recipient-lamports", recipient],
    queryFn: () => rpcFunds.getLamports(recipient as string),
    enabled: sendingSol && Boolean(recipient),
    staleTime: 30_000,
    retry: 1,
  });
  const recipientExists = recipientLamports.data === undefined ? null : recipientLamports.data > 0n;
  const solProblem = sendingSol && funds.data && lamports !== null ? solSendProblem({ balance: funds.data.lamports, lamports, recipientExists }, t) : null;
  const landed = useQuery({
    queryKey: ["send-landed", signature],
    queryFn: async () => (signature ? await rpcLandedTransaction(signature) : null),
    enabled: Boolean(signature),
    refetchInterval: (query) => (query.state.data ? false : 4_000),
    retry: 3,
  });
  const landedOk = landed.data ? landed.data.meta.err === null : null;
  // On the fee relay: this phone simulates the USDC send as the relay compiles it (Kora pays) and
  // the review shows what moves, because some wallets won't preview a transaction Kora has
  // already signed. Display only; onSend builds, checks and signs exactly as before.
  const koraPayer = relay.data?.feePayer ?? null;
  const onRelay = Boolean(koraPayer) && feeRoute({ source: wallet.source, relay: relay.data }) === "relay" && relayPreviewShown(wallet.source, Platform.OS);
  const relayPreview = useQuery({
    queryKey: ["relay-preview", review?.owner ?? null, review?.recipient ?? null, review ? String(review.atomic) : null, review?.references?.join(",") ?? null, koraPayer],
    queryFn: () =>
      previewRelaySend(review as SendRequest, {
        feePayer: koraPayer as string,
        getLatestBlockhash: async () => {
          const { context, value } = await phoneRpc().getLatestBlockhash().send();
          return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight, slot: context.slot };
        },
        simulate: rpcSimulator(),
      }),
    enabled: Boolean(review) && onRelay && !signature,
    staleTime: 30_000,
    retry: false,
  });

  async function onSend() {
    if (!review && !solReview) return;
    setBusy(true);
    setError(null);
    try {
      const sent = solReview
        ? await wallet.signAndSendWithTables([{ instructions: buildSolSendInstructions(solReview), addressLookupTableAddresses: [] }], {
            check: async (compiled) => checkSolSendMessage(solReview, compiled.groups),
          })
        : await wallet.signAndSendWithTables([{ instructions: await buildSendInstructions(review as SendRequest), addressLookupTableAddresses: [] }], {
            check: async (compiled) => checkSendMessage(review as SendRequest, compiled.groups),
            // A wallet app's USDC send may go through Plunko's fee relay (owner-sign.ts).
            feeRelay: true,
          });
      setSignature(sent[0]?.signature ?? null);
      void refreshBalances(queryClient, utils);
    } catch (caught) {
      setError(caught instanceof Error ? sendRefusalLine(caught.message, t) : words.notSent);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }} keyboardShouldPersistTaps="handled">
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{words.eyebrow}</Eyebrow>
          <Text className="mt-1 font-display text-[30px] leading-[36px] text-foreground">{sendingSol ? words.titleSol : words.titleUsdc}</Text>
        </View>
        {wallet.source === "plunko" && relay.data?.enabled !== true ? (
          <Text className="font-sans text-[14px] leading-6 text-muted" accessibilityLiveRegion="polite">
            {PLUNKO_WALLET_SIGN_SOON}
          </Text>
        ) : null}

        {signature ? (
          <Card className="gap-3">
            <Text className="font-sans text-[15px] font-semibold" style={{ color: landedOk === false ? K.destructive : K.good }} accessibilityLiveRegion="polite">
              {landedOk === null
                ? words.confirming
                : landedOk
                  ? solReview
                    ? words.sentSol(formatSolShown(solReview.lamports, t), shortWallet(solReview.recipient))
                    : words.sentUsdc(review ? formatAtomicUsd(review.atomic, t) : "", review ? shortWallet(review.recipient) : "")
                  : words.refused}
            </Text>
            <Button label={words.solscan} variant="secondary" icon="open-outline" onPress={() => void Linking.openURL(`https://solscan.io/tx/${signature}`)} />
            <Button label={words.copySignature} variant="ghost" icon="copy-outline" onPress={() => void Clipboard.setStringAsync(signature)} />
          </Card>
        ) : solReview ? (
          <Card className="gap-3">
            <Text className="font-sans text-[13px] text-muted">{words.whatMoves}</Text>
            <Text className="font-display text-[28px] leading-[34px] text-foreground">{formatSolShown(solReview.lamports, t)} SOL</Text>
            {reviewToLines(reviewName, solReview.recipient, shortWallet).map((line, index) => (
              <Text key={line} className={index === 0 ? "font-sans text-[15px] text-muted" : "font-mono text-[15px] text-foreground"}>
                {line}
              </Text>
            ))}
            <Text className="font-sans text-[13px] leading-5 text-muted">{words.checkSol}</Text>
            <Button label={busy ? words.waitingWallet : words.signSend} icon="arrow-up" loading={busy} disabled={busy} onPress={onSend} />
            <Button label={words.change} variant="ghost" disabled={busy} onPress={() => setSolReview(null)} />
          </Card>
        ) : review ? (
          <Card className="gap-3">
            <Text className="font-sans text-[13px] text-muted">{words.whatMoves}</Text>
            <Text className="font-display text-[28px] leading-[34px] text-foreground">{formatAtomicUsd(review.atomic, t)} USDC</Text>
            {reviewToLines(reviewName, review.recipient, shortWallet).map((line, index) => (
              <Text key={line} className={index === 0 ? "font-sans text-[15px] text-muted" : "font-mono text-[15px] text-foreground"}>
                {line}
              </Text>
            ))}
            {localPerDollar !== null ? (
              <View>
                <Text className="font-sans text-[14px] text-foreground">{scanWords.aboutLocal(formatIn((Number(review.atomic) / 1e6) * localPerDollar, local))}</Text>
                <CoinGeckoAttribution />
              </View>
            ) : null}
            {scanned && review.recipient === scanned.recipient && scanned.label ? <Text className="font-sans text-[13px] leading-5 text-muted">{scanWords.codeLabel(scanned.label)}</Text> : null}
            <Text className="font-sans text-[13px] leading-5 text-muted">{words.checkUsdc}</Text>
            {onRelay ? (
              <RelayPreviewBlock
                preview={relayPreview.data}
                recipientLabel={reviewName ?? shortWallet(review.recipient)}
                walletNote={relayWalletNoteShown(wallet.source)}
              />
            ) : null}
            <Button label={busy ? words.waitingWallet : words.signSend} icon="arrow-up" loading={busy} disabled={busy} onPress={onSend} />
            <Button label={words.change} variant="ghost" disabled={busy} onPress={() => setReview(null)} />
          </Card>
        ) : owner ? (
          <Card className="gap-3">
            {canSendSol ? (
              <View className="flex-row gap-2">
                {(["USDC", "SOL"] as const).map((option) => (
                  <View key={option} className="flex-1">
                    <Button
                      label={option}
                      variant={asset === option ? "primary" : "secondary"}
                      onPress={() => {
                        setAsset(option);
                        setAmountText("");
                      }}
                    />
                  </View>
                ))}
              </View>
            ) : null}
            {scanned ? (
              <View className="gap-1 rounded-lg border p-3" style={{ borderColor: K.border }}>
                <Text className="font-sans text-[13px] font-semibold text-foreground">{scanWords.fromCode}</Text>
                {scanned.label ? <Text className="font-sans text-[13px] leading-5 text-muted">{scanWords.codeLabel(scanned.label)}</Text> : null}
                {scanned.message ? <Text className="font-sans text-[13px] leading-5 text-muted">{scanWords.codeMessage(scanned.message)}</Text> : null}
              </View>
            ) : (
              <Button label={scanWords.scanButton} icon="scan-outline" variant="secondary" onPress={() => router.push("/money/scan" as Href)} />
            )}
            <Text className="text-[13px] font-semibold text-foreground">{words.to}</Text>
            <TextInput value={toText} onChangeText={setToText} autoCapitalize="none" autoCorrect={false} placeholder={words.toPlaceholder} placeholderTextColor={K.secondary} accessibilityLabel={words.toA11y} style={field} />
            {recipientInput.kind === "invalid" ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{words.invalid}</Text> : null}
            {skrName && skrLookup.isLoading ? <Text className="font-sans text-[13px] text-muted">{words.lookingUp(skrName)}</Text> : null}
            {skrName && skrLookup.data && !skrLookup.data.ok ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{skrLookup.data.reason}</Text> : null}
            {recipientName && recipient ? <Text className="font-mono text-[13px] text-foreground">{skrLine(recipientName, recipient, shortWallet)}</Text> : null}
            {recipient === owner ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{words.ownWallet}</Text> : null}
            {sendingSol ? (
              <>
                <Text className="text-[13px] font-semibold text-foreground">{words.amountSol}</Text>
                <TextInput value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" inputMode="decimal" placeholder={formatNumber(0, t.locale, { decimals: 1 })} placeholderTextColor={K.secondary} accessibilityLabel={words.amountSolA11y} style={{ ...field, fontFamily: FONT.textSemibold, fontSize: 18 }} />
                {funds.data ? (
                  <View className="flex-row items-center justify-between">
                    <Text className="font-sans text-[13px] text-muted">{words.inWalletSol(formatSolShown(funds.data.lamports, t))}</Text>
                    {funds.data.lamports > 0n ? <Button label={words.sendAll} variant="ghost" onPress={() => setAmountText(formatSol(funds.data!.lamports))} /> : null}
                  </View>
                ) : null}
                {amountText.trim() && lamports === null ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{words.solZero}</Text> : null}
                {solProblem ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{solProblem}</Text> : null}
                <Button
                  label={words.review}
                  disabled={!recipient || recipient === owner || lamports === null || !funds.data || recipientExists === null || solProblem !== null}
                  onPress={() => {
                    if (!recipient || lamports === null || !owner) return;
                    setReviewName(recipientName);
                    setSolReview({ owner, recipient, lamports });
                  }}
                />
              </>
            ) : (
              <>
            <Text className="text-[13px] font-semibold text-foreground">{words.amountUsdc}</Text>
            <TextInput value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" inputMode="decimal" placeholder={words.upTo(String(SEND_MAX_USD))} placeholderTextColor={K.secondary} accessibilityLabel={words.amountUsdcA11y} style={{ ...field, fontFamily: FONT.textSemibold, fontSize: 18 }} />
            {amountText.trim() && atomic === null ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{words.range(formatLocal(SEND_MIN_USD, "USD", t.locale, { decimals: 2 }), formatLocal(SEND_MAX_USD, "USD", t.locale))}</Text> : null}
            {short ? <Text className="font-sans text-[13px]" style={{ color: K.watch }}>{words.shortUsdc}</Text> : null}
            <Button
              label={words.review}
              disabled={!recipient || recipient === owner || atomic === null || Boolean(short)}
              onPress={() => {
                if (!recipient || atomic === null || !owner) return;
                setReviewName(recipientName);
                setReview({ owner, recipient, atomic, references });
              }}
            />
              </>
            )}
          </Card>
        ) : (
          <Card className="gap-3">
            <Text className="font-sans text-[15px] text-foreground">{words.connect}</Text>
            <Button label={words.connectButton} icon="wallet-outline" loading={wallet.connecting} onPress={() => void wallet.connect()} />
          </Card>
        )}

        {error ? (
          <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
            {error}
          </Text>
        ) : null}
        <AdvancedDisclosure title={words.detailsTitle}>
          <Text className="font-sans text-xs leading-5 text-muted">{words.details(formatSolShown(RENT_EXEMPT_LAMPORTS, t))}</Text>
        </AdvancedDisclosure>
      </ScrollView>
    </ScreenContainer>
  );
}
