import React from 'react'
import { Trash2 } from 'lucide-react-native'
import { Pressable, View } from 'react-native'
import { Label, layout } from './Design'
import { signed } from '../data'
import { useTheme } from '../theme/ThemeContext'

interface BankAccount {
  id: string
  bankName: string
  accountType: 'SAVINGS' | 'CURRENT' | 'CASH' | 'CREDIT'
  accountNumber: string
  balance: number | null
  color: string
}

interface Props {
  account: BankAccount
  onDelete?: (id: string, bankName: string) => void
}

export default function BankAccountCard({ account, onDelete }: Props) {
  const { colors } = useTheme()
  return (
    <View
      style={[
        layout.row,
        { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.muted },
      ]}
    >
      <View style={[layout.col, { flex: 1 }]}>
        <Label
          accessibilityLabel={[
            account.bankName,
            account.accountType,
            account.accountNumber.slice(-4),
          ].join(' ')}
        >
          {account.bankName}
          {account.accountType === 'CASH' ? '' : ' ••' + account.accountNumber.slice(-4)}
        </Label>
      </View>
      <View style={layout.row}>
        <Label kind="bold">{account.balance === null ? '—' : signed(account.balance)}</Label>
        {onDelete && account.accountType !== 'CASH' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'Delete ' + account.bankName}
            onPress={() => onDelete(account.id, account.bankName)}
            style={layout.button}
          >
            <Trash2 color={colors.mutedForeground} size={16} />
          </Pressable>
        )}
      </View>
    </View>
  )
}
