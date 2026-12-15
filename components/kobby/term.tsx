// <Term id="usdc" />: the plain word, dotted underline, and a tap opens a small sheet with the real
// name, what it is and why the saver meets it. The words live in shared/glossary.ts; this only
// draws them in the screen's language, in the same bottom-sheet shape as the sources drawer (components/kobby/ui.tsx).
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Eyebrow, IconButton, K } from "@/components/kobby/ui";
import { useT } from "@/lib/i18n/use-copy";
import { term, termAccessibilityLabel, type TermId } from "@/shared/glossary";

export function TermSheet({ id, visible, onClose }: { id: TermId; visible: boolean; onClose: () => void }) {
  const tr = useT();
  const t = term(id, tr);
  const G = tr.copy.glossary;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={G.close} />
        <SafeAreaView edges={["bottom"]} style={styles.sheet}>
          <View className="flex-row items-start justify-between gap-4">
            <View className="flex-1">
              <Eyebrow>{G.realName}</Eyebrow>
              <Text accessibilityRole="header" className="mt-1 font-display text-2xl text-foreground">
                {t.precise}
              </Text>
            </View>
            <IconButton icon="close" label={G.close} onPress={onClose} />
          </View>
          <Text className="font-sans mt-4 text-base leading-6 text-foreground">{t.sentence}</Text>
          <Text className="mt-4 text-sm font-semibold leading-5 text-foreground">{G.why}</Text>
          <Text className="font-sans mt-1 pb-6 text-sm leading-5 text-muted">{t.why}</Text>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/**
 * The word on its own line of text, tappable. It is a Pressable rather than a nested <Text> so the
 * sheet (a Modal) never sits inside a Text, which Android refuses. `className` styles the word.
 */
export function Term({ id, children, className }: { id: TermId; children?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const tr = useT();
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={termAccessibilityLabel(id, tr)}
        onPress={() => setOpen(true)}
        hitSlop={{ top: 8, bottom: 8 }}
        style={({ pressed }) => ({ alignSelf: "flex-start", opacity: pressed ? 0.65 : 1 })}
      >
        <Text className={className ?? "font-sans text-[13px] leading-5 text-foreground"} style={styles.word}>
          {children ?? term(id, tr).plain}
        </Text>
      </Pressable>
      <TermSheet id={id} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  word: { textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationColor: K.secondary },
  modalRoot: { flex: 1, justifyContent: "flex-end" },
  backdrop: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: K.scrim },
  sheet: {
    backgroundColor: K.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 20,
    paddingTop: 20,
    maxHeight: "60%",
    borderTopWidth: 1,
    borderColor: K.border,
  },
});
