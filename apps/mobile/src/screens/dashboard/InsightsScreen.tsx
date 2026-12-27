import React, { useContext, useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { ChevronLeft, ChevronRight } from 'lucide-react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg'
import { useAuth } from '../../hooks/useauth'
import { useTheme } from '../../theme/ThemeContext'
import { YELLOW } from '../../theme/color'
import { money, signed } from '../../data'
import { spendingReport, shiftMonth, type SpendingPoint } from '../../services/insights'
import {
  Action,
  Bar,
  SectionTitle,
  Heading,
  Hero,
  Label,
  LedgerView,
  Page,
  Pills,
  layout,
} from '../../components/Design'

const periods = ['Daily', 'Monthly'] as const
const top = 12
const baseline = 164
const height = baseline + 38

function tickLabel(rupees: number) {
  for (const [unit, suffix] of [
    [1e7, 'Cr'],
    [1e5, 'L'],
    [1e3, 'k'],
  ] as const) {
    if (rupees >= unit) return `₹${Number((rupees / unit).toFixed(2))}${suffix}`
  }
  return `₹${rupees}`
}

function SpendingChart({ points }: { points: SpendingPoint[] }) {
  const { colors } = useTheme()
  const [width, setWidth] = useState(0)
  const [selected, select] = useState<number | null>(null)
  const peak = Math.max(4, ...points.map((p) => p.amount / 100))
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4))
  const step = Math.ceil(peak / 4 / magnitude) * magnitude
  const ticks = [0, 1, 2, 3, 4].map((n) => tickLabel(n * step))
  // Equal gutters keep the plot itself centred. Native labels occupy separate
  // boxes outside the drawing area, including on narrow Android screens.
  const gutter = Math.max(34, ...ticks.map((label) => label.length * 7 + 12))
  const span = Math.max(1, width - 2 * gutter)
  const last = points.length - 1
  const x = (i: number) => (last ? gutter + (i * span) / last : width / 2)
  const y = (paise: number) => baseline - (paise / (step * 400)) * (baseline - top)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.amount)}`).join(' ')
  // Use the first and last dates, then choose evenly spaced interior ticks.
  const gap = points[0].label.length > 2 ? 40 : 32
  const stride = Math.max(1, Math.ceil((gap * last) / span))
  const count = Math.min(6, Math.floor(last / stride) + 1)
  const indices = Array.from({ length: count }, (_, i) =>
    count === 1 ? 0 : Math.round((i * last) / (count - 1)),
  )
  function inspect(position: number) {
    select(Math.min(last, Math.max(0, Math.round(((position - gutter) * last) / span))))
  }
  const active = selected === null ? undefined : points[selected]
  return (
    <View style={{ alignSelf: 'center', width: '100%', maxWidth: 540 }}>
      <View
        style={{ height }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => inspect(event.nativeEvent.locationX)}
        onResponderMove={(event) => inspect(event.nativeEvent.locationX)}
        onResponderRelease={() => select(null)}
        onResponderTerminate={() => select(null)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={points.map((p) => `${p.date}: ${money(p.amount)}`).join(', ')}
      >
        {width > 0 && (
          <View pointerEvents="none">
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id="spendingFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={colors.primary} stopOpacity={0.22} />
                  <Stop offset="1" stopColor={colors.primary} stopOpacity={0.02} />
                </LinearGradient>
              </Defs>
              {ticks.map((_, i) => (
                <Path
                  key={i}
                  d={`M${gutter} ${y(i * step * 100)}h${span}`}
                  stroke={colors.border}
                  strokeDasharray={i ? '4 5' : undefined}
                />
              ))}
              {last > 0 && (
                <>
                  <Path d={`${line}V${baseline}H${gutter}Z`} fill="url(#spendingFill)" />
                  <Path
                    d={line}
                    fill="none"
                    stroke={colors.primary}
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </>
              )}
              {selected !== null && (
                <Path
                  d={`M${x(selected)} ${top}V${baseline}`}
                  stroke={colors.primary}
                  strokeDasharray="3 4"
                />
              )}
              {points.map(
                (point, i) =>
                  (selected === i || last < 7 || point.amount > 0) && (
                    <Circle
                      key={point.date}
                      cx={x(i)}
                      cy={y(point.amount)}
                      r={selected === i ? 5 : last < 7 ? 3.5 : 2}
                      fill={selected === i || last < 7 ? YELLOW : colors.primary}
                      stroke={colors.primary}
                      strokeWidth={1.5}
                    />
                  ),
              )}
            </Svg>
            {ticks.map((label, i) => (
              <Label
                key={i}
                kind="small"
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.1}
                style={{
                  position: 'absolute',
                  top: y(i * step * 100) - 8,
                  left: 0,
                  width: gutter - 9,
                  textAlign: 'right',
                  fontSize: 11,
                  fontWeight: '400',
                }}
              >
                {label}
              </Label>
            ))}
            {indices.map((i) => (
              <Label
                key={i}
                kind="small"
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.1}
                style={{
                  position: 'absolute',
                  top: baseline + 13,
                  left: x(i) - gap / 2,
                  width: gap,
                  textAlign: 'center',
                  fontSize: 12,
                  fontWeight: '400',
                }}
              >
                {points[i].label}
              </Label>
            ))}
          </View>
        )}
      </View>
      <Label kind="small" style={{ textAlign: 'center' }}>
        {active ? `${active.date} · ${money(active.amount)}` : 'Hold and slide to see amounts'}
      </Label>
    </View>
  )
}

export default function InsightsScreen() {
  const { tools } = useAuth()
  const { colors } = useTheme()
  const data = useContext(LedgerView)
  const [period, setPeriod] = useState<(typeof periods)[number]>('Daily')
  const [selectedMonth, setMonth] = useState<string>()
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
  const current = today.slice(0, 7)
  const month = selectedMonth ?? current
  const daily = period === 'Daily'
  const report = useMemo(
    () => data && spendingReport(data.rows, today, daily ? month : undefined),
    [data, today, daily, month],
  )
  if (!report)
    return (
      <Page>
        <ActivityIndicator color={colors.primary} />
      </Page>
    )
  const { points, categories, income, expense, change, range } = report
  return (
    <Page contentContainerStyle={{ gap: 22 }}>
      <Heading>Insights</Heading>
      <View style={layout.section}>
        <Pills items={periods} selected={period} onSelect={setPeriod} />
        {daily ? (
          <View style={[layout.row, { justifyContent: 'center', gap: 16 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={layout.button}
              onPress={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={21} color={colors.primary} />
            </Pressable>
            <Label kind="bold" style={{ textAlign: 'center', minWidth: 138, flexShrink: 1 }}>
              {range}
            </Label>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Next month"
              disabled={month >= current}
              style={[layout.button, { opacity: month >= current ? 0.3 : 1 }]}
              onPress={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={21} color={colors.primary} />
            </Pressable>
          </View>
        ) : (
          <Label kind="bold" style={{ textAlign: 'center', paddingVertical: 13 }}>
            {range}
          </Label>
        )}
      </View>
      <Hero label="Net spending" value={money(expense)} />
      <SpendingChart key={period + range} points={points} />
      <View style={layout.section}>
        <SectionTitle>Categories</SectionTitle>
        {categories.length ? (
          categories.map(([category, amount]) => (
            <React.Fragment key={category}>
              <View style={layout.row}>
                <Label style={{ flexShrink: 1 }}>{category}</Label>
                <Label kind="bold">{money(amount)}</Label>
              </View>
              <Bar fraction={amount / expense} />
            </React.Fragment>
          ))
        ) : (
          <Label kind="small">No spending for this period.</Label>
        )}
      </View>
      <View style={[layout.card, { backgroundColor: colors.muted }]}>
        <View style={layout.row}>
          <Label>Income</Label>
          <Label kind="bold">{money(income)}</Label>
        </View>
        <View style={layout.row}>
          <Label>Savings</Label>
          <Label kind="bold">{signed(income - expense)}</Label>
        </View>
        {change !== null && <Label kind="small">Spending vs previous month · {change}%</Label>}
        <Action onPress={() => tools('Insights')}>Spending details &amp; alerts ›</Action>
      </View>
    </Page>
  )
}
