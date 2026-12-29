import { useCallback, useEffect, useRef, useState } from 'react'
import { useFocusEffect } from '@react-navigation/native'
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
  type AudioRecorder,
} from 'expo-audio'
import { Mic, Square, Volume2, X } from 'lucide-react-native'
import { readBinary } from '../../device'
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../../theme/ThemeContext'
import { useAuth } from '../../hooks/useauth'
import { languages, locale, readAloudSupported } from '../../../../api/src/shared/languages'
import { request } from '../../data'

type Message = { role: 'user' | 'assistant'; content: string; createdAt: string }
type Chat = { messages: Message[]; used: number; limit: number; date: string }
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10)

const englishStarters = [
  'Where does my money go this month?',
  'How much can I save every month?',
  'What bills are due soon?',
  'Help me plan my budget',
]

// Poll only the small indicator, and only while the mic is running.
function RecordingIndicator({ recorder, color }: { recorder: AudioRecorder; color: string }) {
  const { durationMillis, metering } = useAudioRecorderState(recorder, 160)
  const level = Math.max(0, Math.min(1, ((metering ?? -65) + 65) / 60))
  return (
    <>
      <Text style={{ color, fontVariant: ['tabular-nums'] }}>
        Listening · 0:{String(Math.floor(durationMillis / 1000)).padStart(2, '0')}
      </Text>
      {metering !== undefined && (
        <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: color + '25' }}>
          <View
            style={{ width: `${level * 100}%`, height: 5, borderRadius: 3, backgroundColor: color }}
          />
        </View>
      )}
    </>
  )
}

// The transcript is never rendered as markup. Only text nodes are shown.
export default function AskScreen() {
  const { user, tools } = useAuth()
  const language = locale(user.settings.language)
  const [name, spending, income] = languages[language]
  const starters = language === 'en-IN' ? englishStarters : [spending, income, ...englishStarters.slice(1, 3)]
  const { colors } = useTheme()
  // The tab dock floats above this screen, so the composer stays clear of it.
  const { bottom } = useSafeAreaInsets()
  const typing = useKeyboardState((state) => state.isVisible)
  const dockSpace = typing ? 10 : 14 + bottom + 104
  const [chat, setChat] = useState<Chat | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const scroller = useRef<ScrollView>(null)
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    bitRate: 64000,
    isMeteringEnabled: true,
  })
  const player = useAudioPlayer()
  const [voice, setVoice] = useState<'idle' | 'starting' | 'listening' | 'transcribing'>('idle')
  const [speaking, setSpeaking] = useState<number | null>(null)
  const generation = useRef(0)
  const askingPermission = useRef(false)
  const remaining =
    chat && chat.date === today() ? Math.max(0, chat.limit - chat.used) : chat?.limit

  const stopVoice = useCallback(() => {
    generation.current++
    player.pause()
    setSpeaking(null)
    if (recorder.isRecording)
      void recorder
        .stop()
        .catch(() => {})
        .finally(() => setAudioModeAsync({ allowsRecording: false }))
    setVoice('idle')
  }, [recorder, player])

  useFocusEffect(
    useCallback(() => {
      const subscription = AppState.addEventListener('change', (state) => {
        // Android pauses the activity while its permission dialog is visible.
        // Only a real departure should cancel the pending microphone tap.
        if (state === 'background' && !askingPermission.current) stopVoice()
      })
      const playback = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) setSpeaking(null)
      })
      return () => {
        subscription.remove()
        playback.remove()
        stopVoice()
      }
    }, [stopVoice, player]),
  )

  async function listen() {
    if (!user.settings.voice) return tools('Profile')
    if (voice !== 'idle' || pending) return
    stopVoice()
    const turn = generation.current
    setError('')
    setVoice('starting')
    try {
      let permission = await AudioModule.getRecordingPermissionsAsync()
      if (turn !== generation.current) return
      if (!permission.granted && permission.canAskAgain) {
        askingPermission.current = true
        try {
          permission = await AudioModule.requestRecordingPermissionsAsync()
        } finally {
          askingPermission.current = false
        }
      }
      if (turn !== generation.current) return
      if (!permission.granted)
        throw Error('Allow microphone access in Settings → Apps → Valam → Permissions.')
      if (AppState.currentState === 'background') {
        // The permission result may reach JS before Android delivers onResume.
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer)
            subscription.remove()
            resolve()
          }
          const subscription = AppState.addEventListener('change', (state) => {
            if (state === 'active') done()
          })
          const timer = setTimeout(done, 1500)
        })
      }
      if (turn !== generation.current) return
      if (AppState.currentState === 'background') return setVoice('idle')
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      await recorder.prepareToRecordAsync()
      if (turn !== generation.current) {
        await recorder.stop()
        await setAudioModeAsync({ allowsRecording: false })
        return
      }
      recorder.record({ forDuration: 30 })
      if (Platform.OS === 'android' && !recorder.isRecording)
        throw Error('Could not start the microphone. Close any active call and try again.')
      setVoice('listening')
    } catch (e) {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {})
      if (turn === generation.current) {
        setVoice('idle')
        setError((e as Error).message)
      }
    }
  }

  const finish = useCallback(async () => {
    if (voice !== 'listening') return
    const turn = generation.current
    setVoice('transcribing')
    try {
      const duration = recorder.getStatus().durationMillis
      try {
        await recorder.stop()
      } finally {
        await setAudioModeAsync({ allowsRecording: false })
      }
      if (duration < 350) throw Error('Tap the mic, speak, then tap the red square to finish.')
      if (!recorder.uri) throw Error('No recording. Try again.')
      const audio = await readBinary(recorder.uri)
      if (turn !== generation.current) return
      const { text } = await request<{ text: string }>('voice/transcribe', 'POST', {
        audio,
        web: Platform.OS === 'web',
      })
      if (turn === generation.current)
        setDraft((previous) =>
          [previous.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 500),
        )
    } catch (e) {
      if (turn === generation.current) setError((e as Error).message)
    } finally {
      if (turn === generation.current) setVoice('idle')
    }
  }, [recorder, voice])

  useEffect(() => {
    if (voice !== 'listening') return
    const timer = setTimeout(() => void finish(), 25000)
    return () => clearTimeout(timer)
  }, [voice, finish])

  async function speak(text: string, index: number) {
    stopVoice()
    if (speaking === index) return
    const turn = generation.current
    setError('')
    setSpeaking(index)
    try {
      const { audio } = await request<{ audio: string }>('voice/speak', 'POST', { text })
      if (turn !== generation.current) return
      player.replace({ uri: 'data:audio/wav;base64,' + audio })
      player.play()
    } catch (e) {
      if (turn === generation.current) {
        setSpeaking(null)
        setError((e as Error).message)
      }
    }
  }

  useEffect(() => {
    request<Chat>('ask')
      .then(setChat)
      .catch((e: unknown) => setError((e as Error).message))
  }, [])

  useEffect(() => {
    scroller.current?.scrollToEnd({ animated: true })
  }, [chat, pending])

  async function send(question = draft) {
    const text = question.trim()
    if (!text || pending || !chat || voice !== 'idle') return
    if (!remaining) return setError('Daily limit reached. Come back tomorrow.')
    stopVoice()
    setError('')
    setDraft('')
    setPending(true)
    const mine: Message = { role: 'user', content: text, createdAt: new Date().toISOString() }
    setChat({ ...chat, messages: [...chat.messages, mine] })
    try {
      const reply = await request<{ answer: string; used: number; date: string }>('ask', 'POST', {
        question: text,
      })
      setChat(
        (c) =>
          c && {
            ...c,
            used: reply.used,
            date: reply.date,
            messages: [
              ...c.messages,
              { role: 'assistant', content: reply.answer, createdAt: new Date().toISOString() },
            ],
          },
      )
    } catch (e) {
      setChat((c) => c && { ...c, messages: c.messages.slice(0, -1) })
      setDraft(text)
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  async function newChat() {
    stopVoice()
    setError('')
    setPending(true)
    try {
      await request('ask/new', 'POST', {})
      setChat((c) => (c ? { ...c, messages: [] } : c))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  const bubble = (mine: boolean) => ({
    alignSelf: mine ? ('flex-end' as const) : ('flex-start' as const),
    maxWidth: '86%' as const,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderBottomRightRadius: mine ? 4 : 18,
    borderBottomLeftRadius: mine ? 18 : 4,
    backgroundColor: mine ? colors.primary : colors.card,
  })

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        automaticOffset
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Ask Valam</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
              {chat
                ? `${remaining} of ${chat.limit} questions left today`
                : 'Your personal finance assistant'}
            </Text>
          </View>
          {!!chat?.messages.length && (
            <Pressable onPress={newChat} disabled={pending} hitSlop={10}>
              <Text style={{ color: colors.primary, fontWeight: '600' }}>New chat</Text>
            </Pressable>
          )}
        </View>
        <ScrollView
          ref={scroller}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 18, gap: 10, paddingBottom: 24 }}
          keyboardShouldPersistTaps="handled"
        >
          {!chat?.messages.length && (
            <View style={{ gap: 10, marginTop: 20 }}>
              <Text style={[styles.greeting, { color: colors.foreground }]}>
                Hi {user.name.split(' ')[0]}, what would you like to plan?
              </Text>
              <Text style={{ color: colors.mutedForeground, marginBottom: 6 }}>
                I only see your own recorded spending, budgets, bills and goals. Personal finance
                only.
              </Text>
              {starters.map((q) => (
                <Pressable
                  key={q}
                  onPress={() => send(q)}
                  style={[styles.suggestion, { borderColor: colors.primary }]}
                >
                  <Text style={{ color: colors.primary }}>{q}</Text>
                </Pressable>
              ))}
            </View>
          )}
          {chat?.messages.map((m, i) => (
            <View key={i} style={bubble(m.role === 'user')}>
              <Text
                style={{
                  color: m.role === 'user' ? colors.primaryForeground : colors.foreground,
                  lineHeight: 21,
                }}
              >
                {m.content}
              </Text>
              {m.role === 'assistant' && user.settings.voice && readAloudSupported(language) && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={speaking === i ? 'Stop audio' : 'Read aloud'}
                  style={styles.play}
                  disabled={voice !== 'idle'}
                  hitSlop={6}
                  onPress={() => speak(m.content, i)}
                >
                  {speaking === i ? (
                    <Square size={16} color={colors.primary} />
                  ) : (
                    <Volume2 size={17} color={colors.primary} />
                  )}
                  <Text style={{ color: colors.primary, fontSize: 13 }}>
                    {speaking === i ? 'Stop' : 'Read aloud'}
                  </Text>
                </Pressable>
              )}
            </View>
          ))}
          {pending && (
            <View style={[bubble(false), styles.typing]}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={{ color: colors.mutedForeground }}>Thinking…</Text>
            </View>
          )}
          {!!error && <Text style={{ color: '#b3261e', marginTop: 6 }}>{error}</Text>}
        </ScrollView>
        <View style={{ paddingHorizontal: 14, paddingBottom: dockSpace, gap: 8 }}>
          {!user.settings.voice && (
            <Pressable onPress={() => tools('Profile')}>
              <Text style={{ color: colors.primary }}>Enable voice in Profile</Text>
            </Pressable>
          )}
          <View style={[styles.composer, { backgroundColor: colors.muted }]}>
            {voice === 'idle' ? (
              <TextInput
                value={draft}
                onChangeText={setDraft}
                placeholder={language === 'en-IN' ? 'Ask about your money' : `Ask Valam · ${name}`}
                placeholderTextColor={colors.mutedForeground}
                maxLength={500}
                style={[styles.input, { color: colors.foreground }]}
                multiline
                editable={!pending}
              />
            ) : (
              <View style={[styles.play, { flex: 1, margin: 10 }]}>
                {voice === 'listening' ? (
                  <Pressable accessibilityLabel="Cancel recording" hitSlop={10} onPress={stopVoice}>
                    <X size={20} color={colors.foreground} />
                  </Pressable>
                ) : (
                  <ActivityIndicator color={colors.primary} />
                )}
                {voice === 'listening' ? (
                  <RecordingIndicator recorder={recorder} color={colors.foreground} />
                ) : (
                  <Text style={{ color: colors.foreground }}>
                    {voice === 'starting' ? 'Starting…' : 'Transcribing…'}
                  </Text>
                )}
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={voice === 'listening' ? 'Finish dictation' : 'Dictate a question'}
              style={styles.send}
              hitSlop={4}
              disabled={pending || (voice !== 'idle' && voice !== 'listening')}
              onPress={voice === 'listening' ? finish : listen}
            >
              {voice === 'listening' ? (
                <Square color="#b3261e" fill="#b3261e" size={19} />
              ) : (
                <Mic color={colors.foreground} size={22} />
              )}
            </Pressable>
            <Pressable
              accessibilityLabel="Send"
              disabled={pending || !draft.trim() || !chat || voice !== 'idle'}
              onPress={() => send()}
              style={[
                styles.send,
                {
                  backgroundColor: colors.primary,
                  opacity: pending || !draft.trim() || voice !== 'idle' ? 0.4 : 1,
                },
              ]}
            >
              <Text style={{ color: colors.primaryForeground, fontSize: 17 }}>↑</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  play: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: { fontSize: 24, fontWeight: '700' },
  greeting: { fontSize: 22, fontWeight: '600', lineHeight: 29 },
  suggestion: { borderWidth: 1, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: 22,
    padding: 5,
    gap: 5,
  },
  input: { flex: 1, fontSize: 16, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 8 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
