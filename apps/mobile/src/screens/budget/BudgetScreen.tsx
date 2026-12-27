import { Folder, Ring } from '../../components/Planning'
import { View } from 'react-native'
import React, { useContext } from 'react'
import { ActivityIndicator } from 'react-native'
import { useAuth } from '../../hooks/useauth'
import { money } from '../../data'
import { Action, Label, layout, LedgerView, Page } from '../../components/Design'

export default function BudgetScreen({ navigation }: any) {
  const { user, tools } = useAuth()
  const data = useContext(LedgerView)
  if (!data)
    return (
      <Page>
        <ActivityIndicator />
      </Page>
    )
  const limit = user.monthlyLimit
  const remaining = (limit ?? 0) - data.spent
  const active = (kind: string) => data.plans.filter((p) => p.kind === kind && !p.completed)
  const bills = active('Bill').sort((a, b) => a.due.localeCompare(b.due))
  const goals = active('Goal')
  const limits = active('Budget')
  const next = bills[0]
  return (
    <Page>
      <Label kind="heading" style={{ fontSize: 32, lineHeight: 38, fontWeight: '600' }}>
        Budget
      </Label>
      <View style={layout.row}>
        <View style={[layout.col, { flex: 1 }]}>
          <Label kind="small">
            {limit ? (remaining < 0 ? 'Over budget by' : 'Left this month') : 'Spent this month'}
          </Label>
          <Label kind="hero" numberOfLines={1} adjustsFontSizeToFit>
            {money(limit ? remaining : data.spent)}
          </Label>
        </View>
        <Ring fraction={limit ? data.spent / limit : 0} />
      </View>
      <View style={{ gap: 14 }}>
        <Folder
          kind="limits"
          count={limits.length}
          unit={limits.length === 1 ? 'category' : 'categories'}
          note={limit ? money(limit) + ' a month' : 'Set budget'}
          onPress={() => tools('Limits')}
        />
        <Folder
          kind="bills"
          count={bills.length}
          unit="upcoming"
          subtitle={next ? 'Next: ' + next.name : 'Nothing due'}
          note={next ? money(next.amount) : ''}
          onPress={() => navigation.navigate('Bills')}
        />
        <Folder
          kind="goals"
          count={goals.length}
          unit="saving"
          note={money(goals.reduce((sum, g) => sum + g.saved, 0))}
          onPress={() => navigation.navigate('Goals')}
        />
      </View>
      <Action onPress={() => tools('Forecast')}>Forecast · Next 30 days ›</Action>
    </Page>
  )
}
