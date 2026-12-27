import React, { useState, useCallback } from 'react'
import { FlatList, ActivityIndicator } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect } from '@react-navigation/native'
import { goalAPI } from '../../services/api'
import { money } from '../../data'
import { useTheme } from '../../theme/ThemeContext'
import { Arch, Banner } from '../../components/Planning'
import { Label } from '../../components/Design'
export default function GoalsScreen({ navigation }: any) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  const [goals, setGoals] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const fetchGoals = async () => {
    try {
      setLoading(true)
      const res = await goalAPI.getAll()
      setGoals(res.data.goals || [])
    } catch (error) {
      console.error('Error fetching goals:', error)
    } finally {
      setLoading(false)
    }
  }

  useFocusEffect(
    useCallback(() => {
      fetchGoals()
    }, []),
  )

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'COMPLETED':
        return 'Completed'
      case 'ON_TRACK':
        return 'On Track'
      case 'BEHIND':
        return 'Behind'
      case 'OVERDUE':
        return 'Overdue'
      default:
        return 'No Deadline'
    }
  }

  return (
    <FlatList
      data={goals}
      keyExtractor={(item) => item.id}
      refreshing={loading}
      onRefresh={fetchGoals}
      showsVerticalScrollIndicator={false}
      numColumns={2}
      ListHeaderComponent={
        <Banner
          kind="goals"
          onBack={() => navigation.goBack()}
          onAdd={() => navigation.navigate('AddGoal')}
        />
      }
      contentContainerStyle={{ paddingBottom: 120 + bottom }}
      ListHeaderComponentStyle={{ marginBottom: 28 }}
      columnWrapperStyle={{ paddingHorizontal: 15, marginBottom: 14 }}
      ListEmptyComponent={
        loading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Label style={{ marginHorizontal: 22 }} kind="small">
            No savings goals yet.
          </Label>
        )
      }
      renderItem={({ item }) => (
        <Arch
          name={(item.emoji ? item.emoji + ' ' : '') + item.name}
          fraction={(item.insights?.progressPct ?? 0) / 100}
          note={money(item.savedAmount) + ' of ' + money(item.targetAmount)}
          detail={[
            getStatusLabel(item.insights?.status),
            item.due,
            item.insights?.monthlyRequired ? money(item.insights.monthlyRequired) + '/mo' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={() => navigation.navigate('GoalDetail', { id: item.id })}
        />
      )}
    />
  )
}
