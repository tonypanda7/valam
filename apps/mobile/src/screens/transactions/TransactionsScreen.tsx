import React, { useContext, useState, useCallback } from 'react'
import { View, TextInput, FlatList, Alert, ActivityIndicator } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { Action, Backdrop, Heading, Label, LedgerView, layout } from '../../components/Design'
import { transactionAPI } from '../../services/api'
import { useAuth } from '../../hooks/useauth'
import { useTheme } from '../../theme/ThemeContext'
import TransactionCard, { payment } from '../../components/TransactionCard'
import TransactionDetailModal from '../../components/TransactionDetailModal'

import { ActivityFilters, DateFilter, emptyFilters } from '../../components/ActivityFilters'

function dayLabel(day: string) {
  const date = new Date(day + 'T12:00:00')
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return 'Today'
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(today.getFullYear() !== date.getFullYear() && { year: 'numeric' }),
  })
}

export default function TransactionsScreen() {
  const { colors } = useTheme()
  const [transactions, setTransactions] = useState<any[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [hasMore, setHasMore] = useState(true)
  const [filter, setFilter] = useState<DateFilter>('all')
  const { tools, revision } = useAuth()
  const [selectedTx, setSelectedTx] = useState<any | null>(null)

  const handleManualSync = async () => {
    tools('SMS')
  }

  const fetchTransactions = async (pageNum: number, clear = false) => {
    if (loading && pageNum === 1 && !clear) return
    try {
      setLoading(true)
      const daysParam = filter === 'all' ? undefined : parseInt(filter, 10)
      const res = await transactionAPI.getAll(pageNum, daysParam)
      const newTxs = res.data.Transaction || []
      if (clear) {
        setTransactions(newTxs)
      } else {
        setTransactions((prev) => [...prev, ...newTxs])
      }
      setHasMore(newTxs.length >= 20)
      setPage(pageNum)
    } catch (err) {
      console.error('Error fetching transactions:', err)
    } finally {
      setLoading(false)
    }
  }

  // Refetch when screen gains focus OR filter changes
  useFocusEffect(
    useCallback(() => {
      fetchTransactions(1, true)
    }, [filter, revision]),
  )

  const handleDelete = (id: string) => {
    Alert.alert('Delete Transaction', 'Are you sure you want to delete this transaction record?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await transactionAPI.delete(id)
            fetchTransactions(1, true)
          } catch (err) {
            Alert.alert('Error', 'Failed to delete transaction')
          }
        },
      },
    ])
  }

  const loadMore = () => {
    if (hasMore && !loading) fetchTransactions(page + 1)
  }

  const data = useContext(LedgerView)
  const { bottom } = useSafeAreaInsets()
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const [filters, change] = useState(emptyFilters)
  const local = !!term || Object.values(filters).some(Boolean)
  const month = new Date(Date.now() + 19800000).toISOString().slice(0, 7)
  const dates = React.useMemo(() => new Map(data?.rows.map((r) => [r.id, r.day])), [data])
  const dayOf = (item: any) => dates.get(item.id) ?? item.dateTime.slice(0, 10)
  const visible =
    local && data
      ? data.rows
          .filter(
            (r) =>
              (filter === 'all' || Date.parse(r.recordedAt) >= Date.now() - Number(filter) * 86400000) &&
              (!filters.month || r.day.startsWith(month)) &&
              (!filters.pay || (r.account || 'cash') === filters.pay) &&
              (!filters.min || Math.abs(r.paise) >= Math.round(Number(filters.min) * 100)) &&
              (!filters.max || Math.abs(r.paise) <= Math.round(Number(filters.max) * 100)) &&
              (!filters.type ||
                (filters.type === 'self'
                  ? r.smsType === 'TRANSFER' || r.category.toLowerCase() === 'transfer'
                  : filters.type === 'paid'
                    ? r.paise < 0
                    : r.paise > 0)) &&
              [r.merchant, r.category, r.source, r.reference, r.note, r.day]
                .join(' ')
                .toLowerCase()
                .includes(term),
          )
          .map((r) => ({ ...payment(r, data.accounts), source: r.source }))
      : transactions

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <Backdrop />
      <FlatList
        renderScrollComponent={(props) => <KeyboardAwareScrollView {...props} bottomOffset={24} />}
        data={visible}
        keyExtractor={(item) => item.id}
        refreshing={loading && page === 1}
        onRefresh={() => fetchTransactions(1, true)}
        onEndReached={local ? undefined : loadMore}
        onEndReachedThreshold={0.3}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: 24, paddingHorizontal: 22, paddingBottom: 120 + bottom }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={{ gap: 28, marginBottom: 28 }}>
            <Heading>Activity</Heading>
            <TextInput
              accessibilityLabel="Search payments"
              placeholder="Search payments"
              value={query}
              onChangeText={setQuery}
              clearButtonMode="while-editing"
              returnKeyType="search"
              placeholderTextColor={colors.foreground + '88'}
              style={[
                layout.input,
                { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card },
              ]}
            />
            <ActivityFilters
              accounts={data?.accounts ?? []}
              days={filter}
              setDays={setFilter}
              filters={filters}
              change={change}
            />
          </View>
        }
        ListEmptyComponent={
          !loading ? (
            <Label kind="small">
              {local || filter !== 'all'
                ? 'No matching payments.'
                : 'No payments yet. Add an entry or sync SMS.'}
            </Label>
          ) : null
        }
        ItemSeparatorComponent={() => <View style={{ height: 4 }} />}
        renderItem={({ item, index }) => (
          <View>
            {(!index || dayOf(item) !== dayOf(visible[index - 1])) && (
              <Label kind="small" style={{ marginBottom: 4 }}>
                {dayLabel(dayOf(item))}
              </Label>
            )}
            <TransactionCard
              transaction={item}
              onDelete={item.source === 'Cash' ? handleDelete : undefined}
              onPress={setSelectedTx}
            />
          </View>
        )}
        ListFooterComponent={
          <View style={layout.row}>
            {loading && page > 1 && <ActivityIndicator color={colors.primary} />}
            <Action onPress={() => tools('Search')}>Search &amp; filters</Action>
            <Action onPress={handleManualSync}>Sync SMS</Action>
          </View>
        }
      />
      <TransactionDetailModal
        visible={!!selectedTx}
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        onSave={(txId, newCategory) => {
          setTransactions((prev) =>
            prev.map((t) =>
              t.id === txId ? { ...t, category: newCategory, categorySource: 'MANUAL' } : t,
            ),
          )
          setSelectedTx((prev: any) =>
            prev ? { ...prev, category: newCategory, categorySource: 'MANUAL' } : null,
          )
        }}
      />
    </SafeAreaView>
  )
}
