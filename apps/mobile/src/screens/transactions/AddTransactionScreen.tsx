import React, { useState, useEffect } from 'react'
import { View, TextInput, Pressable, Alert, ActivityIndicator, Keyboard } from 'react-native'
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Mic, Square } from 'lucide-react-native'
import { useAuth } from '../../hooks/useauth'
import { dictatedEntry, useVoice } from '../../Tools'
import { bankAPI, transactionAPI } from '../../services/api'
import { useTheme } from '../../theme/ThemeContext'
import { Label, Pills, layout } from '../../components/Design'
import { Sheet } from '../../components/Sheet'
import { BLUE, YELLOW, fonts } from '../../theme/color'
import { Button, Note } from '../../ui'
import { signed } from '../../data'
const CATEGORIES = [
  { label: 'Food', value: 'FOOD' },
  { label: 'Transport', value: 'TRANSPORT' },
  { label: 'Shopping', value: 'SHOPPING' },
  { label: 'Bills', value: 'UTILITIES' },
  { label: 'Health', value: 'HEALTH' },
  { label: 'Entertainment', value: 'ENTERTAINMENT' },
  { label: 'Salary', value: 'SALARY' },
  { label: 'Investment', value: 'INVESTMENT' },
  { label: 'Transfer', value: 'TRANSFER' },
  { label: 'Other', value: 'OTHER' },
]

export default function AddTransactionScreen({ navigation, route }: any) {
  const { colors } = useTheme()
  const { user } = useAuth()
  const { bottom } = useSafeAreaInsets()
  const typing = useKeyboardState((state) => state.isVisible)
  // Use the space below the navigation header, after the keyboard inset.
  const [height, measure] = useState(0)
  const [picker, setPicker] = useState<'Account' | 'Category'>()
  const compact = typing || (height > 0 && height < 560)
  const tight = height > 0 && height < 325
  const [loading, setLoading] = useState(false)
  const [accounts, setAccounts] = useState<any[]>([])
  const [loadingAccounts, setLoadingAccounts] = useState(true)

  // Form State
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState<'EXPENSE' | 'INCOME' | 'TRANSFER'>('EXPENSE')
  const [bankAccountId, setBankAccountId] = useState('')
  const [category, setCategory] = useState('OTHER')
  const voice = useVoice((text) => {
    const entry = dictatedEntry(text)
    if (entry.amount) setAmount(entry.amount)
    if (entry.merchant) setDescription(entry.merchant)
  }, 'cash')

  useEffect(() => {
    const fetchAccounts = async () => {
      try {
        const res = await bankAPI.getAll()
        const fetchedAccounts = res.data.acc || []
        setAccounts(fetchedAccounts)
        if (fetchedAccounts.length > 0) {
          // If we should use cash, check if a CASH account exists, otherwise fallback to first
          const useCash = route?.params?.useCashAccount
          const cashAcc = useCash
            ? fetchedAccounts.find((a: any) => a.accountType === 'CASH')
            : null
          setBankAccountId(cashAcc ? cashAcc.id : fetchedAccounts[0].id)
        }
      } catch (err) {
        Alert.alert('Error', 'Failed to retrieve accounts list')
      } finally {
        setLoadingAccounts(false)
      }
    }
    fetchAccounts()
  }, [route?.params])

  // Prefill params if navigating with data (e.g. from notification actions)
  useEffect(() => {
    if (route?.params?.prefillType) {
      setType(route.params.prefillType)
    }
    if (route?.params?.prefillCategory) {
      setCategory(route.params.prefillCategory)
    }
    if (route?.params?.prefillDescription) {
      setDescription(route.params.prefillDescription)
    }
  }, [route?.params])

  const handleSubmit = async () => {
    const numericAmount = parseFloat(amount)
    if (!amount || isNaN(numericAmount) || numericAmount <= 0) {
      Alert.alert('Error', 'Please enter a valid amount')
      return
    }
    if (!description.trim()) {
      Alert.alert('Error', 'Please enter a description')
      return
    }
    if (!bankAccountId) {
      Alert.alert('Error', 'You need to select a bank account first')
      return
    }

    try {
      setLoading(true)
      const amountInCents = Math.round(numericAmount * 100)

      // 1. Create the base transaction
      await transactionAPI.add({
        bankAccountId,
        type,
        amount: amountInCents,
        description: description.trim(),
        category,
      })
      Alert.alert('Success', 'Transaction logged successfully!')
      navigation.goBack()
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to record transaction')
    } finally {
      setLoading(false)
    }
  }

  const amountSize = Math.min(46, 350 / Math.max(1, amount.length))
  const account = accounts.find((a) => a.id === bankAccountId)
  const input = [
    layout.input,
    { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card },
  ]
  const accountName = (a: any) =>
    a.accountType === 'CASH' ? a.bankName : a.bankName + ' ••' + a.accountNumber.slice(-4)
  const shortcuts = CATEGORIES.slice(0, 3)
  const moreSelected = CATEGORIES.slice(3).find((c) => c.value === category)
  function choose(which: 'Account' | 'Category') {
    Keyboard.dismiss()
    setPicker(which)
  }
  if (loadingAccounts) return <ActivityIndicator color={colors.primary} />
  return (
    <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1 }}>
      <View
        onLayout={(e) => measure(e.nativeEvent.layout.height)}
        style={{
          flex: 1,
          justifyContent: 'space-between',
          paddingHorizontal: 22,
          paddingBottom: typing ? 8 : bottom + 12,
          gap: compact ? 4 : 12,
        }}
      >
        {!tight && (
          <Pills
            items={['EXPENSE', 'INCOME', 'TRANSFER'] as const}
            selected={type}
            format={(v) => v[0] + v.slice(1).toLowerCase()}
            onSelect={(t) => {
              setType(t)
              if (t === 'INCOME') setCategory('SALARY')
              else if (t === 'TRANSFER') setCategory('TRANSFER')
              else setCategory('OTHER')
            }}
          />
        )}
        {!tight &&
          (accounts.length === 0 ? (
            <Label>No bank accounts found. Please link an account first.</Label>
          ) : (
            <View style={layout.col}>
              <Pressable
                accessibilityLabel="Account"
                accessibilityRole="button"
                accessibilityState={{ expanded: picker === 'Account' }}
                onPress={() => choose('Account')}
                style={[
                  layout.input,
                  layout.row,
                  { borderColor: colors.border, backgroundColor: colors.card },
                ]}
              >
                <Label numberOfLines={1} style={{ flex: 1 }}>
                  {account ? accountName(account) : 'Select account'}
                </Label>
                <Label>⌄</Label>
              </Pressable>
              {picker === 'Account' && (
                <Sheet title="Account" onClose={() => setPicker(undefined)}>
                  {accounts.map((a) => (
                    <Pressable
                      key={a.id}
                      style={[
                        layout.row,
                        layout.button,
                        {
                          paddingHorizontal: 12,
                          backgroundColor: a.id === bankAccountId ? YELLOW : colors.muted,
                        },
                      ]}
                      onPress={() => {
                        setBankAccountId(a.id)
                        setPicker(undefined)
                      }}
                    >
                      <Label
                        numberOfLines={1}
                        style={[{ flexShrink: 1 }, a.id === bankAccountId && { color: BLUE }]}
                      >
                        {accountName(a)}
                      </Label>
                      <Label kind="small" style={a.id === bankAccountId && { color: BLUE }}>
                        {a.balance == null ? '—' : signed(a.balance)}
                      </Label>
                    </Pressable>
                  ))}
                </Sheet>
              )}
            </View>
          ))}
        <View style={{ alignItems: 'center', gap: 4 }}>
          {!compact && <Label kind="small">Enter amount</Label>}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
            <Label kind="hero" style={{ fontSize: amountSize }}>
              ₹
            </Label>
            <TextInput
              accessibilityLabel="Amount"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              placeholder="0"
              placeholderTextColor={colors.foreground}
              style={{
                height: 51,
                fontSize: amountSize,
                fontWeight: '600',
                fontFamily: fonts.display,
                color: colors.foreground,
                padding: 0,
                width: Math.min(240, Math.max(1, amount.length) * amountSize * 0.67),
              }}
            />
          </View>
        </View>
        <View style={layout.row}>
          <TextInput
            style={[...input, { flex: 1 }]}
            accessibilityLabel="Description"
            placeholderTextColor={colors.mutedForeground}
            placeholder="What was it for?"
            value={description}
            onChangeText={setDescription}
            returnKeyType="done"
          />
          {user.settings.voice && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={voice.live ? 'Finish recording' : 'Dictate entry'}
              accessibilityState={{ busy: voice.pending }}
              disabled={loading || voice.pending}
              onPress={() => {
                Keyboard.dismiss()
                void voice.toggle()
              }}
              style={[layout.button, { backgroundColor: voice.live ? YELLOW : colors.muted }]}
            >
              {voice.pending ? (
                <ActivityIndicator color={colors.foreground} />
              ) : voice.live ? (
                <Square size={16} color={BLUE} fill={BLUE} />
              ) : (
                <Mic size={20} color={colors.foreground} />
              )}
            </Pressable>
          )}
        </View>
        {user.settings.voice && !!voice.error && <Note value={voice.error} />}
        {(!height || height >= 220) && (
          <View style={layout.row}>
            {shortcuts.map((cat) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: category === cat.value }}
                key={cat.value}
                onPress={() => setCategory(cat.value)}
                style={[
                  layout.button,
                  {
                    backgroundColor: category === cat.value ? YELLOW : colors.muted,
                    flex: 1,
                    paddingHorizontal: 4,
                  },
                ]}
              >
                <Label
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={category === cat.value && { color: BLUE, fontWeight: '600' }}
                >
                  {cat.label}
                </Label>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More categories"
              onPress={() => choose('Category')}
              style={[
                layout.button,
                {
                  flex: 1,
                  paddingHorizontal: 4,
                  backgroundColor: moreSelected ? YELLOW : colors.muted,
                },
              ]}
            >
              <Label
                numberOfLines={1}
                adjustsFontSizeToFit
                style={moreSelected && { color: BLUE, fontWeight: '600' }}
              >
                {moreSelected?.label ?? 'More'} ⌄
              </Label>
            </Pressable>
          </View>
        )}
        {picker === 'Category' && (
          <Sheet title="Category" onClose={() => setPicker(undefined)}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CATEGORIES.map((cat) => (
                <Pressable
                  key={cat.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: category === cat.value }}
                  onPress={() => {
                    setCategory(cat.value)
                    setPicker(undefined)
                  }}
                  style={[
                    layout.button,
                    {
                      paddingHorizontal: 12,
                      backgroundColor: category === cat.value ? YELLOW : colors.muted,
                    },
                  ]}
                >
                  <Label style={category === cat.value && { color: BLUE }}>{cat.label}</Label>
                </Pressable>
              ))}
            </View>
          </Sheet>
        )}
        {!typing && (
          <View style={{ flex: 1, maxHeight: 264, gap: compact ? 4 : 8 }}>
            {['123', '456', '789', '.0⌫'].map((row) => (
              <View key={row} style={[layout.row, { flex: 1, alignItems: 'stretch' }]}>
                {Array.from(row).map((k) => (
                  <Pressable
                    key={k}
                    accessibilityRole="button"
                    accessibilityLabel={k === '⌫' ? 'Backspace' : k}
                    onPress={() =>
                      setAmount((v) =>
                        k === '⌫' ? v.slice(0, -1) : k === '.' && v.includes('.') ? v : v + k,
                      )
                    }
                    style={[
                      layout.button,
                      { flex: 1, minHeight: 0, backgroundColor: colors.muted },
                    ]}
                  >
                    <Label style={{ fontSize: 20, lineHeight: 25 }}>{k}</Label>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        )}
        <Button
          label={loading ? 'Saving…' : 'Save entry'}
          action={handleSubmit}
          disabled={loading || !accounts.length || voice.live || voice.pending}
        />
      </View>
    </KeyboardAvoidingView>
  )
}
