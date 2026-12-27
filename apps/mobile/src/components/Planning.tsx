import React, { useState } from 'react'
import { Pressable, View } from 'react-native'
import Svg, { Path, Circle } from 'react-native-svg'
import { LinearGradient } from 'expo-linear-gradient'
import { money } from '../data'
import { BLUE, YELLOW } from '../theme/color'
import { useTheme } from '../theme/ThemeContext'
import { Illustration, Textile, PlanKind } from './Art'
import { Label, layout } from './Design'

const labels = {
  limits: ['Limits', 'New limit', BLUE],
  bills: ['Dues', 'Add due', '#0a2f6e'],
  goals: ['Goals', 'New goal', '#14418f'],
}
const white = { color: 'white' }
const heading = { fontSize: 32, lineHeight: 38, fontWeight: '600' } as const
const percent = (fraction: number) => Math.round(100 * Math.max(0, fraction)) + '%'
const fill = (fraction: number) => Math.max(0, Math.min(1, fraction))

export function Banner({
  kind,
  onBack,
  onAdd,
}: {
  kind: PlanKind
  onBack: () => void
  onAdd: () => void
}) {
  const [title, add] = labels[kind]
  return (
    <View
      style={{
        backgroundColor: BLUE,
        height: 180,
        borderBottomLeftRadius: 40,
        borderBottomRightRadius: 40,
        overflow: 'hidden',
        paddingHorizontal: 22,
        paddingTop: 20,
      }}
    >
      <Textile kind="banner" />
      <View style={{ position: 'absolute', bottom: 12, right: 22 }}>
        <Illustration kind={kind} color="white" size={104} />
      </View>
      <View style={layout.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack}
          style={[layout.button, { backgroundColor: 'white', borderRadius: 22 }]}
        >
          <Label style={{ color: BLUE, fontSize: 22, lineHeight: 25 }}>‹</Label>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onAdd}
          style={[layout.button, { backgroundColor: YELLOW, paddingHorizontal: 14 }]}
        >
          <Label kind="bold" style={{ color: BLUE }}>
            + {add}
          </Label>
        </Pressable>
      </View>
      <Label kind="heading" style={[white, heading, { marginTop: 34 }]}>
        {title}
      </Label>
    </View>
  )
}

export function Ring({ fraction }: { fraction: number }) {
  const { colors } = useTheme()
  const length = 75 * Math.PI
  return (
    <View style={layout.center}>
      <Svg width={84} height={84}>
        <Circle cx={42} cy={42} r={37.5} fill={colors.card} stroke={colors.muted} strokeWidth={9} />
        <Circle
          cx={42}
          cy={42}
          r={37.5}
          fill="none"
          stroke={colors.primary}
          strokeWidth={9}
          strokeDasharray={[length, length]}
          strokeDashoffset={length * (1 - fill(fraction))}
          transform="rotate(-90 42 42)"
        />
      </Svg>
      <Label
        numberOfLines={1}
        adjustsFontSizeToFit
        kind="bold"
        style={{ position: 'absolute', maxWidth: 61 }}
      >
        {percent(fraction)}
      </Label>
    </View>
  )
}

export function Folder({
  kind,
  onPress,
  count,
  unit,
  note,
  subtitle,
}: {
  kind: PlanKind
  onPress: () => void
  count: number
  unit: string
  note: string
  subtitle?: string
}) {
  const [name, , color] = labels[kind]
  const goal = kind === 'goals'
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: pressed ? 0.88 : 1,
        borderRadius: 28,
        boxShadow: '0 10px 24px rgba(15,82,186,.18)',
        overflow: 'hidden',
      })}
    >
      <LinearGradient
        colors={goal ? ['#9dbcf5', '#d5e3ff'] : [YELLOW, '#fff8c4']}
        style={{ height: 96 }}
      >
        <Textile kind={goal ? 'whiteDots' : 'dots'} />
        <View style={{ position: 'absolute', top: 6, right: 20 }}>
          <Illustration size={78} kind={kind} color={BLUE} />
        </View>
      </LinearGradient>
      <View
        style={{
          backgroundColor: color,
          borderTopRightRadius: 18,
          marginTop: -6,
          paddingTop: 8,
          paddingHorizontal: 22,
          paddingBottom: 20,
          gap: 16,
        }}
      >
        <View style={{ position: 'absolute', left: 0, top: -24, width: '46%' }}>
          <Svg width="100%" height={25} viewBox="0 0 160 25" preserveAspectRatio="none">
            <Path fill={color} d="M0 25V18Q0 0 18 0H128L160 25Z" />
          </Svg>
        </View>
        <View style={layout.col}>
          <Label kind="bold" style={white}>
            {name}
          </Label>
          <Label
            numberOfLines={1}
            kind="small"
            style={[white, { opacity: 0.8, lineHeight: subtitle ? 16 : 0, height: subtitle ? 16 : 0 }]}
          >
            {subtitle}
          </Label>
        </View>
        <View style={[layout.row, { alignItems: 'flex-end' }]}>
          <Label style={white}>
            <Label kind="hero" style={[white, { fontSize: 34, lineHeight: 40 }]}>
              {count}
            </Label>{' '}
            {unit}
          </Label>
          <Label kind="bold" style={[white, { flexShrink: 1, textAlign: 'right' }]}>
            {note}
          </Label>
        </View>
      </View>
    </Pressable>
  )
}

export function Arch({
  name,
  note,
  fraction,
  onPress,
  detail,
}: {
  name: string
  note: string
  fraction: number
  onPress: () => void
  detail?: string
}) {
  const { colors } = useTheme()
  const dome = { borderTopLeftRadius: 500, borderTopRightRadius: 500 }
  return (
    <View style={{ width: '50%', paddingHorizontal: 7 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityHint={detail}
        onPress={onPress}
        style={({ pressed }) => [
          dome,
          layout.col,
          {
            padding: 12,
            paddingBottom: 16,
            backgroundColor: pressed ? colors.muted : colors.card,
            borderWidth: 1,
            borderColor: colors.line,
          },
        ]}
      >
        <View
          style={[
            dome,
            layout.center,
            {
              aspectRatio: 1,
              overflow: 'hidden',
              marginBottom: 8,
              backgroundColor: colors.card,
              borderWidth: 2,
              borderStyle: 'dotted',
              borderColor: colors.line,
            },
          ]}
        >
          <View
            style={{
              position: 'absolute',
              bottom: 0,
              width: '100%',
              height: `${100 * fill(fraction)}%`,
              backgroundColor: YELLOW,
            }}
          />
          <Label
            kind="heading"
            style={{ color: fraction > 0.35 ? BLUE : colors.primary, fontWeight: '600' }}
          >
            {percent(fraction)}
          </Label>
        </View>
        <Label kind="bold" style={{ textAlign: 'center' }}>
          {name}
        </Label>
        <Label kind="small" style={{ textAlign: 'center' }}>
          {note}
        </Label>
      </Pressable>
    </View>
  )
}

// The slider edits the same draft as the input. Only the existing Save action persists it.
export function BudgetPot({
  amount,
  spent,
  change,
  edit,
  dirty,
  saved,
}: {
  amount: number
  spent: number
  change: (v: string) => void
  edit: () => void
  dirty: boolean
  saved: number
}) {
  const [width, measure] = useState(0)
  const min = 5000,
    max = Math.max(50000, saved / 100),
    value = amount / 100
  const update = (v: number) => change(String(Math.max(min, Math.min(max, Math.round(v / 500) * 500))))
  const slide = (x: number) => {
    if (width) update(min + ((max - min) * x) / width)
  }
  return (
    <View
      style={[
        layout.center,
        {
          height: 260,
          borderTopLeftRadius: 180,
          borderTopRightRadius: 180,
          borderBottomLeftRadius: 26,
          borderBottomRightRadius: 26,
          backgroundColor: BLUE,
          overflow: 'hidden',
          paddingHorizontal: 22,
          gap: 9,
          boxShadow: '0 10px 24px rgba(15,82,186,.2)',
          paddingTop: 20,
        },
      ]}
    >
      <Textile kind="pot" />
      <Label style={white}>Monthly budget</Label>
      <Label kind="hero" numberOfLines={1} adjustsFontSizeToFit style={{ color: YELLOW, fontSize: 42 }}>
        {money(amount)}
      </Label>
      <View
        accessibilityRole="adjustable"
        accessible
        accessibilityLabel="Monthly budget"
        accessibilityValue={{ text: money(amount) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) =>
          update(value + (nativeEvent.actionName === 'increment' ? 500 : -500))
        }
        style={{ height: 44, width: '100%', justifyContent: 'center' }}
        onLayout={(e) => measure(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(e) => slide(e.nativeEvent.locationX)}
        onResponderMove={(e) => slide(e.nativeEvent.locationX)}
      >
        <View
          pointerEvents="none"
          style={{ height: 8, borderRadius: 4, backgroundColor: '#ffffff55', justifyContent: 'center' }}
        >
          <View
            style={{
              left: fill((value - min) / (max - min)) * (width - 24),
              width: 24,
              height: 24,
              borderWidth: 2,
              borderColor: BLUE,
              boxShadow: '0 0 0 2px white',
              borderRadius: 14,
              backgroundColor: YELLOW,
            }}
          />
        </View>
      </View>
      <Label style={white}>
        {money(amount - spent)} {amount >= spent ? 'left to spend' : 'over budget'}
      </Label>
      <Pressable accessibilityRole="button" style={layout.button} onPress={edit}>
        <Label kind="bold" style={{ color: YELLOW }}>
          {dirty ? 'Save budget' : 'Type an amount'}
        </Label>
      </Pressable>
    </View>
  )
}
