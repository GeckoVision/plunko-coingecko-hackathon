import { useState } from "react";
import { Text } from "react-native";

import { Button, Card } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { isPreviewSession, useSession } from "@/lib/state/session";

/**
 * "Look around first": the read-only preview, right under Google and email so a first-time user
 * sees the app before any wallet talk (UX review, 11 Dec 2026). Nobody dead-ends on sign-in.
 * Hidden for a preview that came back to sign in for real: it is already looking around.
 */
export function PreviewSignIn() {
  const { session, signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const copy = useCopy().login.preview;
  if (isPreviewSession(session)) return null;
  return (
    <Card className="gap-3">
      <Text className="font-sans text-sm text-foreground">{copy.line}</Text>
      <Button
        label={copy.button}
        icon="eye-outline"
        variant="secondary"
        loading={busy}
        onPress={() => {
          setBusy(true);
          signIn("preview", null).finally(() => setBusy(false));
        }}
      />
    </Card>
  );
}
