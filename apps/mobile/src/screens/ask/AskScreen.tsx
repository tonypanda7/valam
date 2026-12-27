import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTheme } from '../../theme/ThemeContext'
import { useAuth } from '../../hooks/useauth'
import { request } from '../../data'

type Message = { role: 'user' | 'assistant'; content: string; createdAt: string }
type Chat = { messages: Message[]; used: number; limit: number }

const starters = [
  'Where does my money go this month?',
  'How much can I save every month?',
  'What bills are due soon?',
  'Help me plan my budget',
]

// The transcript is never rendered as markup. Only text nodes are shown.
export default function AskScreen() {
  const { user } = useAuth()
  const { colors } = useTheme()
  // The tab dock floats above this screen, so the composer stays clear of it.
  const { bottom } = useSafeAreaInsets()
  const dockSpace = 14 + bottom + 104
  const [chat, setChat] = useState<Chat | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState('')
  const scroller = useRef<ScrollView>(null)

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
    if (!text || pending || !chat) return
    if (chat.used >= chat.limit) return setError('Daily limit reached. Come back tomorrow.')
    setError('')
    setDraft('')
    setPending(true)
    const mine: Message = { role: 'user', content: text, createdAt: new Date().toISOString() }
    setChat({ ...chat, messages: [...chat.messages, mine] })
    try {
      const reply = await request<{ answer: string; used: number }>('ask', 'POST', {
        question: text,
      })
      setChat(
        (c) =>
          c && {
            ...c,
            used: reply.used,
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
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.title, { color: colors.foreground }]}>Ask Valam</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>
              {chat
                ? `${Math.max(0, chat.limit - chat.used)} of ${chat.limit} questions left today`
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
          <View style={[styles.composer, { backgroundColor: colors.muted }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Ask about your money"
              placeholderTextColor={colors.mutedForeground}
              maxLength={500}
              style={[styles.input, { color: colors.foreground }]}
              multiline
            />
            <Pressable
              accessibilityLabel="Send"
              disabled={pending || !draft.trim() || !chat}
              onPress={() => send()}
              style={[
                styles.send,
                {
                  backgroundColor: colors.primary,
                  opacity: pending || !draft.trim() ? 0.4 : 1,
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
