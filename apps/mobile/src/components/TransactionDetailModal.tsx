import { Sheet } from './Sheet'
import React, { useState } from 'react'
import { View, Pressable, ActivityIndicator } from 'react-native'
import { useTheme } from '../theme/ThemeContext'
import { useAuth } from '../hooks/useauth'
import { transactionAPI } from '../services/api'
import { BLUE, YELLOW } from '../theme/color'
import { REVIEW_CATEGORIES, categoryMeta } from '../theme/categories'
import { money } from '../data'
import { Action, Label, layout } from './Design'
import type { Transaction } from './TransactionCard'
interface Props {
  visible: boolean
  transaction: Transaction | null
  onClose: () => void
  onSave: (transactionId: string, newCategory: string) => void
}

export default function TransactionDetailModal({ visible, transaction, onClose, onSave }: Props) {
  const { edit } = useAuth()
  const { colors } = useTheme()
  const [showDropdown, setShowDropdown] = useState(false)
  const [savingCategory, setSavingCategory] = useState<string | null>(null)

  if (!transaction || !visible) return null

  const handleCategoryChange = async (catValue: string) => {
    if (catValue === transaction.category) {
      setShowDropdown(false)
      return
    }
    try {
      setSavingCategory(catValue)
      await transactionAPI.edit(transaction.id, { category: catValue })
      onSave(transaction.id, catValue)
      setShowDropdown(false)
    } catch (err: any) {
      console.error('Failed to change category:', err)
      alert('Error: Failed to change category. Please try again.')
    } finally {
      setSavingCategory(null)
    }
  }

  const formatDateTime = (dateStr: string) => {
    try {
      const d = new Date(dateStr)
      if (isNaN(d.getTime())) return 'Unspecified Date'
      const datePart = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
      const timePart = d.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
      return transaction?.hasTime ? `${datePart} at ${timePart}` : datePart
    } catch (e) {
      return dateStr
    }
  }

  const close = () => {
    setShowDropdown(false)
    onClose()
  }
  const income = transaction.type === 'INCOME'
  const row = [layout.row, { paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.muted }]
  return (
    <Sheet muted title={income ? 'Received' : 'Paid'} onClose={close}>
      <View style={layout.col}>
        <Label
          kind="hero"
          style={{ fontSize: 34, lineHeight: 40, color: income ? colors.primary : colors.foreground }}
        >
          {income ? '+' : '−'}
          {money(transaction.amount)}
        </Label>
        <Label style={{ fontSize: 18, lineHeight: 23 }}>{transaction.description}</Label>
      </View>
      <View>
        <View style={row}>
          <Label>Date</Label>
          <Label kind="bold" style={{ flexShrink: 1, textAlign: 'right' }}>
            {formatDateTime(transaction.dateTime)}
          </Label>
        </View>
        <Pressable accessibilityRole="button" onPress={() => setShowDropdown(!showDropdown)} style={row}>
          <Label>Category</Label>
          <Label kind="bold" style={{ color: colors.primary }}>
            {categoryMeta(transaction.category).label} ›
          </Label>
        </Pressable>
        {showDropdown && (
          <View style={{ gap: 4 }}>
            {REVIEW_CATEGORIES.map((cat) => (
              <Pressable
                key={cat}
                onPress={() => handleCategoryChange(cat)}
                disabled={!!savingCategory}
                style={[
                  layout.button,
                  { backgroundColor: cat === transaction.category ? YELLOW : colors.card },
                ]}
              >
                {savingCategory === cat ? (
                  <ActivityIndicator />
                ) : (
                  <Label style={cat === transaction.category && { color: BLUE }}>
                    {categoryMeta(cat).label}
                  </Label>
                )}
              </Pressable>
            ))}
          </View>
        )}
        <View style={row}>
          <Label>Account</Label>
          <Label kind="bold" style={{ flexShrink: 1 }}>
            {transaction.bankAccount?.bankName ?? 'Unknown account'}
          </Label>
        </View>
        <View style={row}>
          <Label>Categorized by</Label>
          <Label kind="bold">
            {transaction.categorySource === 'AI'
              ? 'AI'
              : transaction.categorySource === 'STATEMENT'
                ? 'Statement'
                : 'Manual entry'}
          </Label>
        </View>
        {!!transaction.note && <Label>{transaction.note}</Label>}
      </View>
      <Action
        onPress={() => {
          close()
          edit(transaction.id)
        }}
      >
        Edit details &amp; link payments ›
      </Action>
    </Sheet>
  )
}
