import { LinearGradient } from 'expo-linear-gradient'
import { Reveal } from '../../components/Motion'
import { Textile } from '../../components/Art'
import React, { useCallback, useContext, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { transactionAPI } from '../../services/api'
import { useAuth } from '../../hooks/useauth'
import { useTheme } from '../../theme/ThemeContext'
import { BLUE, YELLOW, fonts } from '../../theme/color'
import { money, type Entry } from '../../data'
import TransactionDetailModal from '../../components/TransactionDetailModal'
import TransactionCard, { payment, type Transaction } from '../../components/TransactionCard'
import {
  SectionTitle,
  Icon,
  Action,
  Grid,
  GridRow,
  Hero,
  Label,
  LedgerView,
  Page,
  Tile,
  layout,
} from '../../components/Design'
import { Due } from '../../components/Due'

// Match the ledger's IST calendar even when the phone is in another time zone.
const istOffset = 19800000
const dayMs = 86400000
const ledgerDay = () => new Date(Date.now() + istOffset).toISOString().slice(0, 10)

function useLedgerDay() {
  const [today, setToday] = useState(ledgerDay)
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout>
      function refresh() {
        clearTimeout(timer)
        setToday(ledgerDay())
        timer = setTimeout(refresh, dayMs - ((Date.now() + istOffset) % dayMs))
      }
      refresh()
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh()
      })
      return () => {
        clearTimeout(timer)
        subscription.remove()
      }
    }, []),
  )
  return today
}

function recentDays(today: string) {
  const end = Date.parse(today)
  return Array.from({ length: 7 }, (_, i) =>
    new Date(end - (6 - i) * dayMs).toISOString().slice(0, 10),
  )
}

function Week({
  rows,
  dates,
  selectedDay,
  onSelect,
}: {
  rows: Entry[]
  dates: string[]
  selectedDay: string
  onSelect: (key: string) => void
}) {
  const { colors, dark } = useTheme()
  const size = Math.max(24, Math.min(38, Math.floor((useWindowDimensions().width - 68) / 7) - 6))
  const days = dates.map((key, index) => {
    const date = new Date(key + 'T12:00:00')
    const name =
      index === dates.length - 1 ? 'Today' : date.toLocaleDateString('en-GB', { weekday: 'short' })
    return { name, date, key, amount: 0 }
  })
  for (const row of rows) {
    const day = days.find((d) => d.key === row.day)
    if (day) day.amount += row.net
  }
  const max = Math.max(1, ...days.map((d) => d.amount))
  return (
    <View style={[layout.row, { gap: 4 }]}>
      {days.map(({ name, date, key, amount }) => {
        const fraction = Math.max(0, amount / max)
        const picked = selectedDay === key
        return (
          <Pressable
            accessibilityRole="button"
            onPress={() => onSelect(key)}
            accessibilityState={{ selected: picked }}
            key={key}
            style={{ flex: 1, alignItems: 'center', gap: 4 }}
            accessibilityLabel={`${name} ${date.getDate()}, ${money(amount)}`}
          >
            <Label
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontSize: 12,
                lineHeight: 15,
                ...(picked && { fontWeight: '600', color: colors.primary }),
              }}
            >
              {name}
            </Label>
            <View>
              {picked && (
                <View
                  style={{
                    position: 'absolute',
                    top: -4,
                    left: -4,
                    right: -4,
                    bottom: -4,
                    borderRadius: 30,
                    borderWidth: 1,
                    borderColor: colors.line,
                  }}
                />
              )}
              <View
                style={[
                  layout.center,
                  {
                    width: size,
                    height: size,
                    borderRadius: 24,
                    borderWidth: 1,
                    borderColor: '#9bb5e6',
                    overflow: 'hidden',
                  },
                ]}
              >
                <View
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    width: '100%',
                    height: `${fraction * 100}%`,
                    backgroundColor: dark && fraction <= 0.5 ? '#716e30' : YELLOW,
                  }}
                />
                <Label
                  style={{
                    fontSize: 14,
                    color: fraction > 0.5 ? BLUE : picked ? colors.primary : colors.foreground,
                    fontWeight: picked ? '700' : '300',
                  }}
                >
                  {date.getDate()}
                </Label>
              </View>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

export default function DashboardScreen({ navigation }: any) {
  const { user, tools, pending, revision } = useAuth()
  const { colors } = useTheme()
  const data = useContext(LedgerView)
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState<Transaction | null>(null)
  // Keep the existing on-focus refresh for the first activity page.
  const [firstPage, setFirstPage] = useState<Transaction[]>([])
  useFocusEffect(
    useCallback(() => {
      let active = true
      transactionAPI
        .getAll(1)
        .then(({ data }) => {
          if (active) setFirstPage(data.Transaction.slice(0, 4) as Transaction[])
        })
        .catch((error) => console.error('Error loading recent transactions:', error))
      return () => {
        active = false
      }
    }, [revision]),
  )
  const todayKey = useLedgerDay()
  const today = new Date(todayKey + 'T12:00:00')
  const dates = recentDays(todayKey)
  const [day, setDay] = useState<string>()
  const selectedDay = day && dates.includes(day) ? day : todayKey
  const isToday = selectedDay === todayKey
  const date = new Date(selectedDay + 'T12:00:00')
  const names = user.name.trim().split(/\s+/)
  const initials = names
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
  if (!data)
    return (
      <Page>
        <ActivityIndicator color={colors.primary} />
      </Page>
    )
  const accounts = [
    { id: 'all', short: 'All', name: 'All accounts' },
    ...data.accounts.map((a) => {
      const short = a.name.split(' ')[0]
      const duplicate = data.accounts.filter((b) => b.name.split(' ')[0] === short).length > 1
      return {
        id: a.suffix,
        short: duplicate ? `${short} ••${a.suffix}` : short,
        name: `${a.name} ••${a.suffix}`,
      }
    }),
    { id: 'cash', short: 'Cash', name: 'Cash' },
  ]
  const account = accounts.find((a) => a.id === filter) ?? accounts[0]
  const all = account.id === 'all'
  const rows = all ? data.rows : data.rows.filter((r) => (r.account || 'cash') === account.id)
  const month = todayKey.slice(0, 7)
  const spent = all
    ? data.spent
    : rows.reduce((sum, r) => sum + (r.day.startsWith(month) ? r.net : 0), 0)

  const dues = data.plans
    .filter((p) => p.kind === 'Bill' && !p.completed)
    .sort((a, b) => a.due.localeCompare(b.due))
  const goals = data.plans
    .filter((p) => p.kind === 'Goal' && !p.completed && p.saved < p.amount)
    .sort((a, b) => (a.due || '9999-12-31').localeCompare(b.due || '9999-12-31'))
    .slice(0, 2)
  const payments = rows.filter((r) => r.day === selectedDay)
  const daily = payments.reduce((sum, r) => sum + r.net, 0)
  return (
    <Page>
      <View style={layout.row}>
        <View style={{ flex: 1 }}>
          <Label
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              fontFamily: fonts.display,
              fontSize: 28,
              lineHeight: 33,
              marginBottom: 2,
              fontWeight: '500',
            }}
          >
            Welcome, {names[0]}
          </Label>
          <Label kind="small">
            {today.toLocaleDateString('en-GB', { weekday: 'long' }) +
              ', ' +
              today.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}
          </Label>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Profile"
          onPress={() => navigation.navigate('Settings')}
          style={{ borderRadius: 22, boxShadow: '0 0 0 3px ' + YELLOW }}
        >
          <LinearGradient
            colors={[BLUE, '#4f86e0']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[layout.center, { width: 44, height: 44, borderRadius: 22 }]}
          >
            <Label kind="bold" style={{ color: YELLOW }}>
              {initials}
            </Label>
          </LinearGradient>
        </Pressable>
      </View>
      <View style={{ gap: 10, alignItems: 'center' }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ width: '100%', flexGrow: 0 }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 2 }}
        >
          {accounts.map((a) => (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityState={{ selected: a.id === account.id }}
              onPress={() => setFilter(a.id)}
              style={[
                layout.center,
                {
                  paddingHorizontal: 12,
                  minHeight: 36,
                  borderRadius: 99,
                  backgroundColor: a.id === account.id ? YELLOW : 'transparent',
                },
              ]}
            >
              <Label
                style={{
                  fontSize: 13,
                  color: a.id === account.id ? BLUE : colors.foreground,
                  fontWeight: a.id === account.id ? '600' : '300',
                }}
              >
                {a.short}
              </Label>
            </Pressable>
          ))}
        </ScrollView>
        <Reveal key={account.id + selectedDay} style={{ alignItems: 'center', gap: 10 }}>
          <Hero
            large
            label={
              isToday
                ? 'Spent today'
                : 'Spent on ' + date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
            }
            value={money(daily)}
          />
          <Label kind="small">{money(spent)} this month</Label>
        </Reveal>
      </View>
      <Week
        rows={rows}
        dates={dates}
        selectedDay={selectedDay}
        onSelect={(key) => setDay(key === todayKey ? undefined : key)}
      />
      <Grid>
        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate('AddTransaction')}
          style={({ pressed }) => [
            layout.row,
            { minHeight: 136, backgroundColor: BLUE, padding: 22, opacity: pressed ? 0.9 : 1 },
          ]}
        >
          <Textile kind="entry" />
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,.3)', 'transparent', 'transparent', 'rgba(0,20,70,.42)']}
            locations={[0, 0.04, 0.94, 1]}
            style={{ position: 'absolute', inset: 0 }}
          />
          <View style={[layout.col, { flex: 1 }]}>
            <Label kind="bold" style={{ fontSize: 24, lineHeight: 30, color: '#fff' }}>
              Add an entry
            </Label>
            <Label style={{ fontSize: 13, lineHeight: 16, color: '#fff' }}>
              Cash, card or account
            </Label>
          </View>
          <Icon name="add" size={52} color="#fff" />
        </Pressable>
        <GridRow>
          <Tile title="Import" icon="imp" onPress={() => tools('Import')} />
          <Tile
            title={pending ? pending + ' to review' : 'All reviewed ✓'}
            subtitle="Categories"
            icon="activity"
            accent="yellow"
            onPress={() => navigation.navigate('Review')}
          />
        </GridRow>
      </Grid>
      <View style={layout.section}>
        <SectionTitle>
          {isToday
            ? 'Today’s payments'
            : 'Payments on ' + date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
        </SectionTitle>
        <Reveal key={'list' + account.id + selectedDay}>
          {payments.map((r) => (
            <TransactionCard
              key={r.id}
              transaction={firstPage.find((t) => t.id === r.id) ?? payment(r, data.accounts)}
              onPress={setSelected}
            />
          ))}
          {!payments.length && (
            <Label kind="small" style={{ marginVertical: 13 }}>
              Nothing recorded on this day.
            </Label>
          )}
        </Reveal>
      </View>
      <View style={layout.section}>
        <View style={layout.row}>
          <SectionTitle>Upcoming dues</SectionTitle>
          <Action onPress={() => navigation.navigate('Bills')}>View all ›</Action>
        </View>
        <View style={[layout.card, { backgroundColor: colors.muted }]}>
          {dues.slice(0, 2).map((d) => (
            <Due key={d.id} {...d} date={new Date(d.due + 'T00:00:00')} />
          ))}
          {!dues.length && <Label>Nothing due</Label>}
        </View>
      </View>
      <View style={layout.section}>
        <View style={layout.row}>
          <SectionTitle>Savings goals</SectionTitle>
          <Action onPress={() => navigation.navigate('Goals')}>View all ›</Action>
        </View>
        <View style={[layout.card, { backgroundColor: colors.muted }]}>
          {goals.map((goal) => (
            <Pressable
              key={goal.id}
              accessibilityRole="button"
              onPress={() => navigation.navigate('GoalDetail', { id: goal.id })}
              style={[layout.row, { gap: 14 }]}
            >
              <View
                style={[
                  layout.center,
                  { backgroundColor: YELLOW, borderRadius: 14, width: 52, height: 54 },
                ]}
              >
                <Label kind="bold" style={{ color: BLUE }}>
                  {Math.floor((goal.saved / goal.amount) * 100)}%
                </Label>
              </View>
              <View style={[layout.col, { flex: 1 }]}>
                <Label numberOfLines={1}>
                  {goal.emoji ? `${goal.emoji} ` : ''}
                  {goal.name}
                </Label>
                <Label kind="small">
                  {money(goal.saved)} of {money(goal.amount)} saved
                </Label>
              </View>
              <Label kind="heading" style={{ color: colors.primary }}>
                ›
              </Label>
            </Pressable>
          ))}
          {!goals.length && (
            <View style={layout.row}>
              <Label>No active goals</Label>
              <Action onPress={() => navigation.navigate('AddGoal')}>New goal ›</Action>
            </View>
          )}
        </View>
      </View>
      <TransactionDetailModal
        visible={!!selected}
        transaction={selected}
        onClose={() => setSelected(null)}
        onSave={() => setSelected(null)}
      />
    </Page>
  )
}
