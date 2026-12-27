import { Banner } from '../../components/Planning'
import { Sheet } from '../../components/Sheet'
import { Textile } from '../../components/Art'
import { useReducedMotion } from '../../components/Motion'
import React, { useState, useCallback } from 'react'
import {
  View,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
  Animated,
  PanResponder,
  Platform,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { useTheme } from '../../theme/ThemeContext'
import { BLUE, YELLOW } from '../../theme/color'
import { billAPI, goalAPI } from '../../services/api'
import { Action, Label, layout } from '../../components/Design'
import { Due } from '../../components/Due'
import { Button } from '../../ui'

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function SwipeDue({ bill, open }: { bill: any; open: (action: 'paid' | 'delete' | 'details') => void }) {
  const { colors } = useTheme()
  const reduced = useReducedMotion()
  const dragged = React.useRef(false)
  const x = React.useRef(new Animated.Value(0)).current
  const reset = () => {
    if (reduced) x.setValue(0)
    else
      Animated.timing(x, { toValue: 0, duration: 160, useNativeDriver: Platform.OS !== 'web' }).start()
  }
  const swipe = PanResponder.create({
    onStartShouldSetPanResponderCapture: () => {
      dragged.current = false
      return false
    },
    onPanResponderGrant: () => {
      dragged.current = true
    },
    onMoveShouldSetPanResponderCapture: (_, g) =>
      Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_, g) => x.setValue(Math.max(-112, Math.min(112, g.dx))),
    onPanResponderTerminate: reset,
    onPanResponderRelease: (_, g) => {
      reset()
      if (Math.abs(g.dx) > 60) open(g.dx > 0 ? 'paid' : 'delete')
    },
  })
  return (
    <View style={{ overflow: 'hidden', borderRadius: 18 }} {...swipe.panHandlers}>
      <View style={{ position: 'absolute', inset: 1, flexDirection: 'row' }}>
        <View style={{ flex: 1, justifyContent: 'center', paddingLeft: 14, backgroundColor: YELLOW }}>
          <Label kind="bold" style={{ color: BLUE }}>
            ✓ Paid
          </Label>
        </View>
        <View
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'flex-end',
            paddingRight: 14,
            backgroundColor: '#0a2f6e',
          }}
        >
          <Label kind="bold" style={{ color: 'white' }}>
            Delete
          </Label>
        </View>
      </View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (!dragged.current) open('details')
          }}
          style={{
            borderRadius: 18,
            padding: 14,
            borderWidth: 1,
            borderColor: colors.line,
            backgroundColor: colors.card,
          }}
        >
          <Due {...bill} date={bill.dueDate} />
        </Pressable>
      </Animated.View>
    </View>
  )
}

export default function BillsScreen({ navigation }: any) {
  const { colors, dark } = useTheme()
  const [focus, show] = useState<{ bill: any; action: 'details' | 'delete' | 'paid' }>()
  const [picked, selectDay] = useState(false)
  const { bottom } = useSafeAreaInsets()
  const [goals, setGoals] = useState<any[]>([])
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear())
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth() + 1) // 1-indexed
  const [selectedDay, setSelectedDay] = useState<number | null>(new Date().getDate())
  const [calendarBills, setCalendarBills] = useState<Record<string, any[]>>({})
  const [allBills, setAllBills] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const loadData = async () => {
    try {
      setLoading(true)
      const [calRes, listRes, goalRes] = await Promise.all([
        billAPI.calendar(currentYear, currentMonth),
        billAPI.getAll(),
        goalAPI.getAll(),
      ])
      setCalendarBills(calRes.data.data || {})
      setAllBills(listRes.data.bills || [])
      setGoals(goalRes.data.goals || [])
    } catch (error) {
      console.error('Error fetching bills:', error)
      Alert.alert('Error', 'Failed to retrieve bills data')
    } finally {
      setLoading(false)
    }
  }

  useFocusEffect(
    useCallback(() => {
      loadData()
    }, [currentYear, currentMonth]),
  )

  const handlePrevMonth = () => {
    if (currentMonth === 1) {
      setCurrentMonth(12)
      setCurrentYear((prev) => prev - 1)
    } else {
      setCurrentMonth((prev) => prev - 1)
    }
    setSelectedDay(null)
  }

  const handleNextMonth = () => {
    if (currentMonth === 12) {
      setCurrentMonth(1)
      setCurrentYear((prev) => prev + 1)
    } else {
      setCurrentMonth((prev) => prev + 1)
    }
    setSelectedDay(null)
  }

  const handlePayBill = async (id: string) => {
    try {
      setLoading(true)
      await billAPI.pay(id)
      Alert.alert('Success', 'Bill marked as paid! Next instance created.')
      loadData()
    } catch (error) {
      Alert.alert('Error', 'Failed to pay bill')
      setLoading(false)
    }
  }

  const handleDeleteBill = (id: string) => {
    Alert.alert(
      'Delete Bill',
      'Are you sure you want to delete this bill reminder? Recurring instances will stop.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setLoading(true)
              await billAPI.delete(id)
              Alert.alert('Success', 'Bill deleted')
              loadData()
            } catch (error) {
              Alert.alert('Error', 'Failed to delete bill')
              setLoading(false)
            }
          },
        },
      ],
    )
  }

  // Generate Calendar Grid
  const getDaysInMonth = (year: number, month: number) => new Date(year, month, 0).getDate()
  const getFirstDayOfWeek = (year: number, month: number) => new Date(year, month - 1, 1).getDay()

  const daysInMonth = getDaysInMonth(currentYear, currentMonth)
  const firstDayOfWeek = (getFirstDayOfWeek(currentYear, currentMonth) + 6) % 7

  const daysArray: (number | null)[] = []
  for (let i = 0; i < firstDayOfWeek; i++) {
    daysArray.push(null)
  }
  for (let i = 1; i <= daysInMonth; i++) {
    daysArray.push(i)
  }

  const handleDeleteGoal = (goal: any) => {
    Alert.alert('Delete Goal', `Remove "${goal.name}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await goalAPI.delete(goal.id)
            loadData()
          } catch (err) {
            Alert.alert('Error', 'Failed to delete goal')
          }
        },
      },
    ])
  }

  const deadlines = goals.filter(
    (g) =>
      g.deadline &&
      g.deadline.getMonth() + 1 === currentMonth &&
      g.deadline.getFullYear() === currentYear,
  )
  const selectedBills = selectedDay ? calendarBills[String(selectedDay)] || [] : []
  const renderDue = (bill: any) => (
    <SwipeDue key={bill.id} bill={bill} open={(action) => show({ bill, action })} />
  )
  const monthSwipe = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) =>
      Math.abs(g.dx) > 15 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (g.dx > 60) handlePrevMonth()
      if (g.dx < -60) handleNextMonth()
    },
  })
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 + bottom, gap: 28 }}
    >
      <Banner
        kind="bills"
        onBack={() => navigation.goBack()}
        onAdd={() => navigation.navigate('AddBill')}
      />
      <View
        {...monthSwipe.panHandlers}
        style={{
          marginHorizontal: 22,
          backgroundColor: dark ? colors.card : '#f6f9ff',
          paddingTop: 28,
          paddingHorizontal: 14,
          paddingBottom: 16,
          gap: 14,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 20,
          borderTopLeftRadius: 90,
          borderTopRightRadius: 90,
          overflow: 'hidden',
        }}
      >
        <Textile kind="calendar" />
        <View style={[layout.row, { justifyContent: 'center', gap: 2 }]}>
          <Pressable accessibilityLabel="Previous month" style={layout.button} onPress={handlePrevMonth}>
            <Label kind="bold" style={{ color: colors.primary, fontSize: 22, lineHeight: 26 }}>
              ‹
            </Label>
          </Pressable>
          <Label kind="bold">
            {MONTH_NAMES[currentMonth - 1]} {currentYear}
          </Label>
          <Pressable accessibilityLabel="Next month" style={layout.button} onPress={handleNextMonth}>
            <Label kind="bold" style={{ color: colors.primary, fontSize: 22, lineHeight: 26 }}>
              ›
            </Label>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 4 }}>
          {Array.from('MTWTFSS').map((d, i) => (
            <Label key={i} kind="small" style={{ width: '14.2857%', textAlign: 'center' }}>
              {d}
            </Label>
          ))}
          {daysArray.map((d, i) => {
            const due = d && calendarBills[String(d)]?.length
            return (
              <View key={i} style={[layout.center, { width: '14.2857%' }]}>
                {d !== null && (
                  <Pressable
                    onPress={() => {
                      setSelectedDay(d)
                      selectDay(true)
                    }}
                    style={[
                      layout.center,
                      {
                        width: '94%',
                        maxWidth: 42,
                        height: 42,
                        borderRadius: 24,
                        backgroundColor: due ? YELLOW : 'transparent',
                        borderWidth: selectedDay === d ? 2 : 0,
                        borderColor: colors.primary,
                      },
                    ]}
                  >
                    <Label style={due ? { color: BLUE, fontWeight: '600' } : undefined}>{d}</Label>
                    {deadlines.some((g) => g.deadline.getDate() === d) && (
                      <View
                        style={{
                          position: 'absolute',
                          bottom: 4,
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: due ? BLUE : colors.primary,
                        }}
                      />
                    )}
                  </Pressable>
                )}
              </View>
            )
          })}
        </View>
        {picked && selectedBills.map(renderDue)}
        {deadlines
          .filter((g) => g.deadline.getDate() === selectedDay)
          .map((g) => (
            <View key={g.id} style={layout.row}>
              <Action onPress={() => navigation.navigate('GoalDetail', { id: g.id })}>{g.name} ›</Action>
              <Action onPress={() => handleDeleteGoal(g)}>Delete goal</Action>
            </View>
          ))}
      </View>
      <View style={[layout.section, { paddingHorizontal: 22 }]}>
        {loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : allBills.length ? (
          [...allBills].sort((a, b) => +a.dueDate - +b.dueDate).map(renderDue)
        ) : (
          <Label>Nothing due</Label>
        )}
        {!!allBills.length && (
          <Label kind="small" style={{ textAlign: 'center' }}>
            Swipe right when paid, left to delete
          </Label>
        )}
      </View>
      {focus && (
        <Sheet title={focus.bill.name} onClose={() => show(undefined)}>
          <Due {...focus.bill} date={focus.bill.dueDate} />
          <Label kind="small">
            {focus.bill.dueDate.toLocaleDateString('en-IN', { dateStyle: 'long' })} ·{' '}
            {focus.bill.frequency}
          </Label>
          {focus.action !== 'delete' && (
            <Button
              label="Mark paid"
              disabled={loading}
              action={() => {
                show(undefined)
                handlePayBill(focus.bill.id)
              }}
            />
          )}
          {focus.action !== 'paid' && (
            <Action
              disabled={loading}
              onPress={() => {
                show(undefined)
                handleDeleteBill(focus.bill.id)
              }}
            >
              Delete
            </Action>
          )}
        </Sheet>
      )}
    </ScrollView>
  )
}
