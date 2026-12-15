import * as Clipboard from 'expo-clipboard'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { Ionicons } from '@expo/vector-icons'
import { router, type Href } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { Linking, ScrollView, Text, View } from 'react-native'

import { BackButton, Button, Card, Eyebrow, K } from '@/components/kobby/ui'
import { ScreenContainer } from '@/components/screen-container'
import { useT } from '@/lib/i18n/use-copy'
import { formatMoney } from '@/shared/i18n/format'
import { payRefusalKind, payRefusalLine, readPayCode } from '@/shared/pay-request'
import { SEND_MAX_USD } from '@/shared/send'

/**
 * Scan to pay (founder, 15 Dec 2026): the camera reads a payment code and hands it to Send, where
 * the saver sees the address and the amount before the wallet opens. This screen moves nothing: a
 * code Plunko will not pay is refused here, by name. The refusal takes the camera's place, with its
 * own title, so it never reads as "the camera could not read it" (founder, 15 Dec 2026).
 */
export default function ScanScreen() {
  const t = useT()
  const words = t.copy.moneyMove.scan
  const [permission, requestPermission] = useCameraPermissions()
  // A refusal takes the camera's place until the saver asks to scan again.
  const [refusal, setRefusal] = useState<{ title: string; line: string } | null>(null)
  const [pasteProblem, setPasteProblem] = useState<string | null>(null)
  // One code is handed on once: the camera reports the same code many times a second.
  const handed = useRef(false)

  const onCode = useCallback(
    (text: string) => {
      if (handed.current) return
      const read = readPayCode(text)
      if (!read.ok) {
        handed.current = true
        setPasteProblem(null)
        setRefusal({
          title: payRefusalKind(read.reason) === 'unreadable' ? words.unreadableTitle : words.refusedTitle,
          line: payRefusalLine(read.reason, words.refusals, formatMoney(SEND_MAX_USD, 'USD', t.locale)),
        })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined)
        return
      }
      handed.current = true
      router.replace({ pathname: '/money/send', params: { code: text.trim() } } as unknown as Href)
    },
    [t.locale, words],
  )

  const scanAgain = () => {
    handed.current = false
    setRefusal(null)
  }

  const onPaste = async () => {
    const text = await Clipboard.getStringAsync().catch(() => '')
    if (!text.trim()) {
      setPasteProblem(words.pasteEmpty)
      return
    }
    handed.current = false
    onCode(text)
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 16 }}>
        <BackButton fallback="/" />
        <View>
          <Eyebrow>{words.eyebrow}</Eyebrow>
          <Text accessibilityRole="header" className="mt-1 font-display text-[30px] leading-[36px] text-foreground">
            {words.title}
          </Text>
          <Text className="font-sans mt-1 text-sm leading-5 text-muted">{words.lead}</Text>
        </View>

        {refusal ? (
          <Card className="gap-3" style={{ borderColor: K.watch, backgroundColor: K.watchSoft }}>
            <View accessibilityLiveRegion="assertive" accessibilityRole="alert" className="gap-2">
              <View className="flex-row items-center gap-2">
                <Ionicons name="hand-left-outline" size={22} color={K.watch} />
                <Text className="flex-1 font-display text-[20px] leading-7 text-foreground">{refusal.title}</Text>
              </View>
              <Text className="font-sans text-[15px] leading-6 text-foreground">{refusal.line}</Text>
              <Text className="font-sans text-[14px] leading-5 text-muted">{words.nothingMoved}</Text>
            </View>
            <Button label={words.scanAgain} icon="scan-outline" onPress={scanAgain} />
          </Card>
        ) : permission?.granted ? (
          <View
            accessible
            accessibilityLabel={words.cameraA11y}
            style={{
              aspectRatio: 1,
              borderRadius: 16,
              overflow: 'hidden',
              borderWidth: 1,
              borderColor: K.border,
              backgroundColor: K.surface,
            }}
          >
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => onCode(data)}
            />
          </View>
        ) : (
          <Card className="gap-3">
            <Text className="font-sans text-[15px] leading-6 text-foreground">
              {permission && !permission.canAskAgain ? words.blocked : words.allow}
            </Text>
            {permission && !permission.canAskAgain ? (
              <Button
                label={words.openSettings}
                icon="settings-outline"
                variant="secondary"
                onPress={() => void Linking.openSettings()}
              />
            ) : (
              <Button label={words.allowButton} icon="camera-outline" onPress={() => void requestPermission()} />
            )}
          </Card>
        )}

        {pasteProblem && !refusal ? (
          <Text accessibilityLiveRegion="polite" className="font-sans text-[14px] leading-6" style={{ color: K.watch }}>
            {pasteProblem}
          </Text>
        ) : null}

        <Button label={words.paste} icon="clipboard-outline" variant="secondary" onPress={() => void onPaste()} />
      </ScrollView>
    </ScreenContainer>
  )
}
