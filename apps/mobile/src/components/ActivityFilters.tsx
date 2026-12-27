import React, { useState } from 'react'
import { View, Pressable, ScrollView } from 'react-native'
import { money, Summary } from '../data'
import { BLUE, YELLOW } from '../theme/color'
import { useTheme } from '../theme/ThemeContext'
import { Button, Field } from '../ui'
import { Label, layout } from './Design'
import { Sheet } from './Sheet'

export type DateFilter = 'all' | '10' | '30' | '90'
export const emptyFilters = { month: false, pay: '', min: '', max: '', type: '' }
type Filters = typeof emptyFilters
const names = { date: 'Date', pay: 'Payment method', amount: 'Amount', type: 'Type' }
type Key = keyof typeof names
export function ActivityFilters({
  accounts,
  days,
  setDays,
  filters,
  change,
}: {
  accounts: Summary['accounts']
  days: DateFilter
  setDays: (v: DateFilter) => void
  filters: Filters
  change: (v: Filters) => void
}) {
  const { colors } = useTheme()
  const [sheet, show] = useState<Key>()
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const choices: Record<Key, string[][]> = {
    date: [
      ['month', 'This month'],
      ['30', 'Last 30 days'],
      ['90', 'Last 90 days'],
      ['10', 'Last 10 days'],
    ],
    pay: [...accounts.map((a) => [a.suffix, a.name + ' ••' + a.suffix]), ['cash', 'Cash']],
    amount: [],
    type: [
      ['paid', 'Money paid'],
      ['received', 'Money received'],
      ['self', 'Self-transfers'],
    ],
  }
  const values = {
    date: filters.month ? 'month' : days === 'all' ? '' : days,
    pay: filters.pay,
    type: filters.type,
    amount:
      filters.min || filters.max
        ? money(Math.round(Number(filters.min) * 100)) +
          (filters.max ? ' to ' + money(Math.round(Number(filters.max) * 100)) : '+')
        : '',
  }
  const invalid =
    [min, max].some((v) => v && !/^\d+(\.\d{1,2})?$/.test(v)) || (!!max && Number(min) > Number(max))
  const close = () => show(undefined)
  function pick(key: Key, value: string) {
    const next = values[key] === value ? '' : value
    if (key === 'date') {
      setDays(next === '10' || next === '30' || next === '90' ? next : 'all')
      change({ ...filters, month: next === 'month' })
    } else change({ ...filters, [key]: next })
    close()
  }
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 8 }}
      >
        {(Object.keys(names) as Key[]).map((key) => {
          const value = values[key]
          const label = key === 'amount' ? value : choices[key].find(([v]) => value === v)?.[1]
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: !!value }}
              onPress={() => {
                setMin(filters.min)
                setMax(filters.max)
                show(key)
              }}
              style={[
                layout.center,
                {
                  minHeight: 38,
                  paddingHorizontal: 14,
                  borderRadius: 12,
                  backgroundColor: value ? YELLOW : colors.muted,
                },
              ]}
            >
              <Label
                kind="small"
                style={{ color: value ? BLUE : colors.foreground, fontWeight: value ? '600' : '300' }}
              >
                {label || names[key]} ▾
              </Label>
            </Pressable>
          )
        })}
        {Object.values(values).some(Boolean) && (
          <Pressable
            style={layout.center}
            onPress={() => {
              change(emptyFilters)
              setDays('all')
            }}
          >
            <Label kind="bold" style={{ color: colors.primary }}>
              Clear
            </Label>
          </Pressable>
        )}
      </ScrollView>
      {sheet && (
        <Sheet title={sheet === 'type' ? 'Payment type' : names[sheet]} onClose={close}>
          {sheet === 'amount' ? (
            <>
              <Field keyboardType="decimal-pad" label="Minimum ₹" value={min} onChangeText={setMin} />
              <Field keyboardType="decimal-pad" label="Maximum ₹" value={max} onChangeText={setMax} />
              {invalid && <Label kind="small">Enter a valid amount range.</Label>}
              <Button
                label="Apply"
                disabled={invalid}
                action={() => {
                  change({ ...filters, min, max })
                  close()
                }}
              />
            </>
          ) : (
            <View>
              {choices[sheet].map(([v, label]) => (
                <Pressable
                  key={v}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: values[sheet] === v }}
                  onPress={() => pick(sheet, v)}
                  style={[
                    layout.row,
                    { paddingVertical: 16, borderBottomWidth: 1, borderColor: colors.muted },
                  ]}
                >
                  <Label>{label}</Label>
                  <Label style={{ color: colors.primary }}>{values[sheet] === v ? '●' : '○'}</Label>
                </Pressable>
              ))}
            </View>
          )}
        </Sheet>
      )}
    </>
  )
}
