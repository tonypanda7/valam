import { Sheet } from '../../components/Sheet'
import { Reveal } from '../../components/Motion'
import { Flower, Textile } from '../../components/Art'
import React, { useState, useCallback } from 'react'
import { View, ScrollView, Pressable, ActivityIndicator, Alert } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { useTheme } from '../../theme/ThemeContext'
import { BLUE, YELLOW } from '../../theme/color'
import { Label, Action, layout } from '../../components/Design'
import { Button } from '../../ui'
import { money } from '../../data'
import { reviewAPI } from '../../services/api'
import { CATEGORY_META, REVIEW_CATEGORIES } from '../../theme/categories'

export default function ReviewScreen() {
  const { colors } = useTheme()
  const [loading, setLoading] = useState(true)
  const [queue, setQueue] = useState<any[]>([])
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [applyToAll, setApplyToAll] = useState<Record<string, boolean>>({})
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const [width, measure] = useState(0)
  const [focused, focus] = useState<string>()
  const [done, complete] = useState(0)
  const fetchQueue = async () => {
    try {
      setLoading(true)
      const res = await reviewAPI.getQueue()
      setQueue(res.data.transactions || [])
      complete(0)
    } catch (err) {
      console.error('Failed to retrieve review queue:', err)
      Alert.alert('Error', 'Failed to retrieve review queue')
    } finally {
      setLoading(false)
    }
  }

  useFocusEffect(
    useCallback(() => {
      fetchQueue()
    }, []),
  )

  const dismiss = (id: string) => setQueue((p) => p.filter((t) => t.id !== id))

  const handleConfirm = async (tx: any) => {
    const category = selected[tx.id]
    if (!category) {
      Alert.alert('Select a category', 'Please choose a category before confirming.')
      return
    }
    try {
      setSubmittingId(tx.id)
      await reviewAPI.correct(tx.id, category, !!applyToAll[tx.id])
      dismiss(tx.id)
      complete((n) => n + 1)
      focus(undefined)
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.message || 'Failed to update category')
    } finally {
      setSubmittingId(null)
    }
  }

  const cardWidth = Math.round(width * 0.86)
  const tx = queue.find((item) => item.id === focused)
  const active = tx && selected[tx.id]
  const submitting = !!submittingId
  if (loading && !queue.length) return <ActivityIndicator color={colors.primary} />
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ gap: 28, paddingHorizontal: 22, paddingBottom: 80 }}
    >
      <View onLayout={(e) => measure(e.nativeEvent.layout.width)}>
        {!queue.length ? (
          <Reveal
            style={[
              layout.center,
              { minHeight: 320, backgroundColor: BLUE, borderRadius: 22, overflow: 'hidden', gap: 16 },
            ]}
          >
            <Textile kind="done" />
            <Label kind="hero" style={{ color: YELLOW }}>
              ✓
            </Label>
            <Label kind="heading" style={{ color: 'white' }}>
              All caught up
            </Label>
          </Reveal>
        ) : (
          width > 0 && (
            <ScrollView
              horizontal
              snapToInterval={cardWidth + 10}
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingRight: width - cardWidth }}
            >
              {queue.map((item) => (
                <View
                  key={item.id}
                  style={[
                    layout.card,
                    {
                      padding: 22,
                      gap: 18,
                      borderWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: colors.card,
                      width: cardWidth,
                      minHeight: 420,
                      justifyContent: 'space-between',
                    },
                  ]}
                >
                  <View style={layout.col}>
                    <Label kind="heading" style={{ fontWeight: '600' }}>
                      {item.description}
                    </Label>
                    <Label kind="small">
                      {new Date(item.dateTime).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                      })}{' '}
                      · {item.bankAccount?.bankName}
                    </Label>
                  </View>
                  <View style={layout.center}>
                    <View style={{ opacity: 0.22 }}>
                      <Flower size={130} />
                    </View>
                    <View
                      style={{
                        position: 'absolute',
                        backgroundColor: BLUE,
                        borderRadius: 4,
                        borderTopLeftRadius: 14,
                        borderBottomRightRadius: 14,
                        paddingVertical: 4,
                        paddingHorizontal: 12,
                        transform: [{ rotate: '-4deg' }],
                      }}
                    >
                      <Label style={{ fontSize: 22, lineHeight: 26, color: YELLOW }}>
                        {item.type === 'INCOME' ? '+' : ''}
                        {money(item.amount)}
                      </Label>
                    </View>
                  </View>
                  <View style={layout.row}>
                    <Label kind="small">What was this for?</Label>
                    <Pressable
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="More categories and skip"
                      onPress={() => focus(item.id)}
                    >
                      <Label kind="bold" style={{ color: colors.primary }}>
                        •••
                      </Label>
                    </Pressable>
                  </View>
                  <View style={{ gap: 10 }}>
                    {(
                      [
                        ['FOOD', 'TRANSPORT'],
                        ['SHOPPING', 'OTHER'],
                      ] as const
                    ).map((pair) => (
                      <View style={[layout.row, { gap: 10 }]} key={pair[0]}>
                        {pair.map((cat) => (
                          <Pressable
                            key={cat}
                            accessibilityRole="button"
                            onPress={() => {
                              setSelected((p) => ({ ...p, [item.id]: cat }))
                              focus(item.id)
                            }}
                            style={[
                              layout.button,
                              {
                                flex: 1,
                                borderWidth: 1,
                                borderColor: colors.border,
                                minHeight: 46,
                                backgroundColor: selected[item.id] === cat ? YELLOW : colors.card,
                              },
                            ]}
                          >
                            <Label style={selected[item.id] === cat && { color: BLUE }}>
                              {cat === 'FOOD' ? 'Food' : CATEGORY_META[cat].label}
                            </Label>
                          </Pressable>
                        ))}
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
          )
        )}
      </View>
      {!!queue.length && (
        <Reveal key={done}>
          <Label kind="small" style={{ textAlign: 'center', paddingTop: 12 }}>
            {done} of {queue.length + done} done · swipe for more
          </Label>
        </Reveal>
      )}
      {tx && (
        <Sheet title={tx.description} onClose={() => focus(undefined)}>
          <Label kind="small">
            {new Date(tx.dateTime).toLocaleString('en-IN', {
              day: 'numeric',
              month: 'short',
              ...(tx.hasTime ? { hour: 'numeric', minute: '2-digit' } : {}),
            })}{' '}
            · {tx.bankAccount?.bankName} · {tx.type === 'INCOME' ? '+' : '−'}
            {money(tx.amount)}
          </Label>
          {!!tx.reviewReason && <Label kind="small">{tx.reviewReason}</Label>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {REVIEW_CATEGORIES.map((cat) => (
              <Pressable
                key={cat}
                accessibilityRole="button"
                disabled={submitting}
                accessibilityState={{ selected: active === cat }}
                onPress={() => setSelected((p) => ({ ...p, [tx.id]: cat }))}
                style={[
                  layout.button,
                  { paddingHorizontal: 12, backgroundColor: active === cat ? YELLOW : colors.muted },
                ]}
              >
                <Label style={active === cat && { color: BLUE, fontWeight: '600' }}>
                  {CATEGORY_META[cat].label}
                </Label>
              </Pressable>
            ))}
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: !!applyToAll[tx.id] }}
            onPress={() => setApplyToAll((p) => ({ ...p, [tx.id]: !p[tx.id] }))}
            style={layout.row}
          >
            <View
              style={[
                layout.center,
                { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: colors.line },
              ]}
            >
              {applyToAll[tx.id] && <Label>✓</Label>}
            </View>
            <Label kind="small" style={{ flex: 1 }}>
              Apply to similar transactions from this merchant
            </Label>
          </Pressable>
          <Button
            label={submitting ? 'Saving…' : 'Confirm'}
            action={() => handleConfirm(tx)}
            disabled={!active || submitting}
          />
          <Action
            disabled={submitting}
            onPress={() => {
              dismiss(tx.id)
              focus(undefined)
            }}
          >
            Skip
          </Action>
        </Sheet>
      )}
    </ScrollView>
  )
}
