import React from 'react'
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../theme/ThemeContext'
import { Label, layout } from './Design'
import { Reveal, useReducedMotion } from './Motion'

type Props = React.PropsWithChildren<{ title: string; onClose: () => void; muted?: boolean }>
export function Sheet({ title, onClose, muted, children }: Props) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const reduced = useReducedMotion()
  return (
    <Modal visible transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior="padding"
        automaticOffset
        style={{ flex: 1, alignItems: 'center', backgroundColor: 'rgba(8,20,50,.4)' }}
      >
        <Pressable accessibilityLabel="Dismiss" style={StyleSheet.absoluteFill} onPress={onClose} />
        <Reveal
          rise={22}
          style={{
            maxHeight: '85%',
            marginTop: 'auto',
            width: '100%',
            maxWidth: Platform.OS === 'web' ? 420 : undefined,
            paddingHorizontal: 12,
            marginBottom: bottom + 12,
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: colors.card, borderRadius: 28 }}
            contentContainerStyle={{ padding: 20, gap: 16 }}
          >
            <View style={layout.row}>
              <Label
                kind={muted ? 'small' : 'heading'}
                style={{ flex: 1, ...(!muted && { fontSize: 18 }) }}
              >
                {title}
              </Label>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                style={layout.button}
                onPress={onClose}
              >
                <Label kind="bold" style={{ color: colors.primary }}>
                  ✕
                </Label>
              </Pressable>
            </View>
            {children}
          </ScrollView>
        </Reveal>
      </KeyboardAvoidingView>
    </Modal>
  )
}
