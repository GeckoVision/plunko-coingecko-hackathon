import { Modal, Platform, Text, View } from "react-native";

import { Button, K } from "@/components/kobby/ui";
import { useCopy } from "@/lib/i18n/use-copy";
import { useKobby } from "@/lib/state/kobby-store";

export function SeekerSaveSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { update } = useKobby();
  const W = useCopy().seekerSave;
  const close = () => {
    update({ seekerPromptSeen: true });
    onClose();
  };
  const isWeb = Platform.OS === "web";
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: K.scrim }}>
        <View style={{ backgroundColor: K.bg, padding: 20, borderTopLeftRadius: 28, borderTopRightRadius: 28, gap: 12 }}>
          <Text className="font-display text-2xl text-foreground">{W.title}</Text>
          <Text className="font-sans text-sm leading-6 text-muted">{isWeb ? W.web : W.phone}</Text>
          {!isWeb ? <Button label={W.save} onPress={close} /> : null}
          <Button label={W.later} variant="ghost" onPress={close} />
        </View>
      </View>
    </Modal>
  );
}
