import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import * as Crypto from "expo-crypto";
import { router, usePathname, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { AdvancedDisclosure } from "@/components/kobby/trust";
import { Button, Card, Eyebrow, K, Mascot } from "@/components/kobby/ui";
import { track } from "@/lib/data/events";
import { commitmentFailureLog, commitmentFailureMessage } from "@/lib/wallet/commitment-session";
import { shortWallet } from "@/lib/wallet/today-wallet";
import { useT } from "@/lib/i18n/use-copy";
import { useMoment } from "@/lib/state/kobby-store";
import { isPreviewSession, upgradeHref, useSession } from "@/lib/state/session";
import { signatureDetail, signatureOutcome } from "@/shared/events";
import { MOMENTS } from "@/shared/track-copy";
import {
  COMMITMENT_STORAGE_KEY,
  CommitmentError,
  buildCommitmentMessage,
  commitmentCopy,
  commitmentNonce,
  commitmentRecord,
  parseStoredCommitment,
  signedLine,
  type CommitmentPart,
  type StoredCommitment,
} from "@/shared/commitment";

import { useCommitmentSigner } from "./commitment-signer";
import { ReminderPrompt } from "./reminders-ui";

export interface GoalCommitmentProps {
  goal: string;
  amount: number;
  currency: string;
  /** "YYYY-MM" or a Date. */
  byMonth: string | Date;
  parts: CommitmentPart[];
  /** Called after a new signature is checked and stored. */
  onSigned?: (record: StoredCommitment) => void;
  /** False on Sign: the fish never appears there. */
  fish?: boolean;
  /** True on Sign: once signed, the card is two lines and the copy and re-sign buttons stay on Track. */
  compact?: boolean;
}

/**
 * "Confirm my goal": the connected wallet (or, for a Google or email saver, the Plunko account)
 * signs a plain-text goal commitment. A message
 * signature, never a transaction, so it costs no SOL and works with an empty wallet. The
 * signature is checked on the phone, then kept under kobby:commitment:v1.
 */
export function GoalCommitment({ goal, amount, currency, byMonth, parts, onSigned, fish = true, compact = false }: GoalCommitmentProps) {
  const signer = useCommitmentSigner();
  const t = useT();
  // The preview cannot sign by itself: the card offers the way to connect a wallet and come back here.
  const preview = isPreviewSession(useSession().session);
  const pathname = usePathname();
  const copy = commitmentCopy(signer.signedBy, t);
  const words = t.copy.commitment;
  const [record, setRecord] = useState<StoredCommitment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The first signature a user ever makes here: the fish nods once. The line itself always shows.
  const firstSignature = useMoment(MOMENTS.firstSignature, record !== null);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(COMMITMENT_STORAGE_KEY)
      .then((raw) => {
        if (live) setRecord(parseStoredCommitment(raw));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  async function onSign() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const nonce = commitmentNonce(Crypto.getRandomBytes(16));
      const date = new Date();
      const signed = await signer.sign((address) =>
        buildCommitmentMessage({ goal, amount, currency, byMonth, parts, address, nonce, date }),
      );
      const next = commitmentRecord({ ...signed, nonce, at: new Date() });
      await AsyncStorage.setItem(COMMITMENT_STORAGE_KEY, JSON.stringify(next));
      setRecord(next);
      onSigned?.(next);
      track("signature_result", signatureDetail("promise", "ok"));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : String(caught);
      // Counted as a kind and an outcome only; the wallet's own words stay on the phone.
      track("signature_result", signatureDetail("promise", caught instanceof CommitmentError ? "refused" : signatureOutcome(message)));
      // Class, MWA code and lengths only: never the text, the address or the signature.
      console.warn(commitmentFailureLog(caught));
      setError(commitmentFailureMessage(caught, caught instanceof CommitmentError));
    } finally {
      setBusy(false);
    }
  }

  async function onCopy() {
    if (!record) return;
    await Clipboard.setStringAsync(`${record.message}\n${copy.copiedLabel}: ${record.signature}`);
    setCopied(true);
  }

  return (
    <Card className="gap-3">
      <Eyebrow>{words.eyebrow}</Eyebrow>
      {record ? null : (
        <Text className="font-sans text-sm text-foreground">{copy.intro}</Text>
      )}
      {record ? (
        <View className="gap-2">
          <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.good }}>
            {signedLine(record, t)}
          </Text>
          <View className="flex-row items-center gap-2">
            {firstSignature && fish ? <Mascot size={32} mood="idle" /> : null}
            <Text className="font-sans flex-1 text-[13px] leading-5 text-foreground">{copy.signedMoment}</Text>
          </View>
          {/* Once signed: the one-time question about local reminders (hidden on web and once answered). */}
          <ReminderPrompt />
          <AdvancedDisclosure title={words.details}>
            <Text className="font-mono text-xs text-muted" selectable>
              {record.message}
            </Text>
          </AdvancedDisclosure>
          {compact ? null : (
            <>
              <Button label={copied ? words.copied : words.copy} icon="copy-outline" variant="secondary" onPress={onCopy} />
              <Button label={words.signAgain} variant="ghost" loading={busy} disabled={!signer.available} onPress={onSign} />
            </>
          )}
        </View>
      ) : (
        <View className="gap-1">
          <Button
            label={busy ? copy.waiting : copy.confirm}
            icon="checkmark-circle-outline"
            loading={busy}
            disabled={!signer.available}
            onPress={onSign}
          />
          <Text className="font-sans text-xs text-muted">{copy.signedNote}</Text>
        </View>
      )}
      {!signer.available ? (
        <Text className="font-sans text-xs text-muted">{signer.unavailableReason ?? words.openInWallet}</Text>
      ) : null}
      {!signer.available && preview && !record ? (
        <Button label={t.copy.judgePath.connectToSign} icon="wallet-outline" variant="secondary" onPress={() => router.push(upgradeHref(pathname) as Href)} />
      ) : null}
      {error ? (
        <Text accessibilityLiveRegion="polite" className="font-sans text-sm" style={{ color: K.destructive }}>
          {error}
        </Text>
      ) : null}
      {error && signer.mayAskWhichWallet && signer.address ? (
        <Text className="font-sans text-xs text-muted">
          {words.pickWallet(shortWallet(signer.address))}
        </Text>
      ) : null}
    </Card>
  );
}
