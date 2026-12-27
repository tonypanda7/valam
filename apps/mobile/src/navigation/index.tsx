import { Activity } from '../Tools'
import { useAuth } from '../hooks/useauth'
import { useReducedMotion, Reveal } from '../components/Motion'
import React from 'react'
import {
  NavigationIndependentTree,
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
} from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { View, Pressable, Platform, StatusBar, KeyboardAvoidingView } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { createNavigationContainerRef, StackActions } from '@react-navigation/native'
import { Heading, Backdrop, Icon, Label, layout, LedgerView } from '../components/Design'
import InsightsScreen from '../screens/dashboard/InsightsScreen'
import { useTheme } from '../theme/ThemeContext'
import DashboardScreen from '../screens/dashboard/DashboardScreen'
import TransactionsScreen from '../screens/transactions/TransactionsScreen'
import AddTransactionScreen from '../screens/transactions/AddTransactionScreen'
import AccountsScreen from '../screens/accounts/AccountsScreen'
import ReviewScreen from '../screens/review/ReviewScreen'
import SettingsScreen from '../screens/settings/SettingsScreen'
import GoalDetailScreen from '../screens/goals/GoalDetailScreen'
import AddGoalScreen from '../screens/goals/AddGoalScreen'
import BudgetScreen from '../screens/budget/BudgetScreen'
import AddBillScreen from '../screens/bills/AddBillScreen'

import GoalsScreen from '../screens/goals/GoalsScreen'
import BillsScreen from '../screens/bills/BillsScreen'
const Stack = createNativeStackNavigator()
const Tab = createBottomTabNavigator()

const TAB_ITEMS = [
  { name: 'Dashboard', label: 'Home', icon: 'home' },
  { name: 'Transactions', label: 'Activity', icon: 'activity' },
  { name: 'Ask', label: 'Ask AI', icon: 'ask' },
  { name: 'Insights', label: 'Insights', icon: 'insights' },
  { name: 'Budget', label: 'Budget', icon: 'budget' },
] as const

export function Dock({ current, open }: { current?: string; open: (route: string) => void }) {
  const { colors, dark } = useTheme()
  const insets = useSafeAreaInsets()
  const web = Platform.OS === 'web'
  return (
    <View
      style={{
        position: 'absolute',
        left: 16,
        right: 16,
        bottom: 14 + insets.bottom,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        padding: 8,
        borderRadius: 28,
        borderWidth: 1,
        borderColor: 'rgba(15,82,186,.25)',
        backgroundColor: web ? colors.glass : dark ? 'rgba(17,27,54,.97)' : 'rgba(255,255,255,.97)',
        boxShadow: '0 10px 30px rgba(15,82,186,.16)',
        ...(web
          ? {
              backdropFilter: 'blur(18px) saturate(1.6)',
              WebkitBackdropFilter: 'blur(18px) saturate(1.6)',
            }
          : {}),
      }}
    >
      {TAB_ITEMS.map(({ name, label, icon }) => {
        const center = icon === 'ask',
          active = current === name
        const color = center
          ? colors.primaryForeground
          : active
            ? colors.primary
            : colors.mutedForeground
        return (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            onPress={() => open(name)}
            style={[
              layout.center,
              center
                ? { width: 54, height: 54, borderRadius: 27, backgroundColor: colors.primary }
                : { width: 58, flexShrink: 1, minHeight: 48, gap: 2 },
            ]}
          >
            <Icon name={icon} color={color} />
            {!center && (
              <Label
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{ color, fontSize: 11, lineHeight: 13, fontWeight: active ? '600' : '300' }}
              >
                {label}
              </Label>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

function AskScreen() {
  const { user, edit } = useAuth()
  const data = React.useContext(LedgerView)
  const { bottom } = useSafeAreaInsets()
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      <Backdrop />
      <KeyboardAvoidingView
        style={{ flex: 1, paddingHorizontal: 22, paddingTop: 24, paddingBottom: 120 + bottom }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {data && (
          <Activity key={user.email} data={data} profile={user} ask open={(row) => edit(row.id)} />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
function AppTabs() {
  const reduced = useReducedMotion()
  return (
    <Tab.Navigator
      screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'fade' }}
      tabBar={({ state, navigation }) => (
        <Dock current={state.routes[state.index].name} open={(name) => navigation.navigate(name)} />
      )}
    >
      <Tab.Screen name="Dashboard" component={DashboardScreen} />
      <Tab.Screen name="Transactions" component={TransactionsScreen} />
      <Tab.Screen name="Ask" component={AskScreen} />
      <Tab.Screen name="Insights" component={InsightsScreen} />
      <Tab.Screen name="Budget" component={BudgetScreen} />
    </Tab.Navigator>
  )
}

export const navigationRef = createNavigationContainerRef()
export function openFromPanel(name: string) {
  if (!navigationRef.isReady()) return
  navigationRef.dispatch(
    name === 'AddTransaction'
      ? StackActions.push(name)
      : StackActions.popTo('AppTabs', { screen: name }),
  )
}

const titles: Record<string, string> = {
  AddTransaction: 'Add entry',
  GoalDetail: 'Goal',
  AddGoal: 'New goal',
  AddBill: 'Add a due',
  Settings: 'Profile',
  Bills: 'Dues',
}
function SecondaryScreen({ route, navigation, children }: any) {
  const { colors } = useTheme()
  const { bottom } = useSafeAreaInsets()
  if (route.name === 'AppTabs') return children
  if (['AddGoal', 'AddBill', 'GoalDetail'].includes(route.name)) {
    const close = () => navigation.goBack()
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: 'rgba(8,20,50,.4)',
          paddingHorizontal: 12,
          paddingBottom: bottom + 12,
        }}
      >
        <Pressable accessibilityLabel="Dismiss" onPress={close} style={{ flex: 1 }} />
        <Reveal
          rise={20}
          style={{
            backgroundColor: colors.card,
            height: '80%',
            borderRadius: 28,
            paddingTop: 14,
            overflow: 'hidden',
          }}
        >
          <View style={[layout.row, { paddingHorizontal: 20, paddingBottom: 12 }]}>
            <Label kind="heading" style={{ fontSize: 18 }}>
              {titles[route.name]}
            </Label>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={layout.button}
              onPress={close}
            >
              <Label kind="bold" style={{ color: colors.primary }}>
                ✕
              </Label>
            </Pressable>
          </View>
          {children}
        </Reveal>
      </View>
    )
  }
  const showDock = !['AddTransaction', 'Review', 'AddGoal', 'AddBill', 'GoalDetail'].includes(route.name)
  return (
    <SafeAreaView
      edges={['top']}
      style={{ flex: 1, backgroundColor: route.name === 'Settings' ? colors.muted : colors.background }}
    >
      {route.name !== 'Settings' && <Backdrop />}
      {!['Bills', 'Goals'].includes(route.name) && (
        <View style={{ paddingTop: 24, paddingHorizontal: 22, paddingBottom: 28 }}>
          <Heading back={() => navigation.goBack()}>{titles[route.name] ?? route.name}</Heading>
        </View>
      )}
      {children}
      {showDock && (
        <Dock
          current={['Bills', 'Goals'].includes(route.name) ? 'Budget' : undefined}
          open={(name) =>
            name === 'AddTransaction'
              ? navigation.navigate(name)
              : navigation.popTo('AppTabs', { screen: name })
          }
        />
      )}
    </SafeAreaView>
  )
}

export const Navigation = () => {
  const reduced = useReducedMotion()
  const { colors, dark } = useTheme()
  const navTheme = {
    ...(dark ? DarkTheme : DefaultTheme),
    colors: {
      ...(dark ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
    },
  }

  return (
    <NavigationIndependentTree>
      <NavigationContainer ref={navigationRef} theme={navTheme}>
        <StatusBar
          barStyle={dark ? 'light-content' : 'dark-content'}
          backgroundColor="transparent"
          translucent={true}
        />
        <Stack.Navigator
          screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'default' }}
          screenLayout={(props) => <SecondaryScreen {...props} />}
        >
          <Stack.Screen name="AppTabs" component={AppTabs} />
          <Stack.Screen name="Settings" component={SettingsScreen} />
          <Stack.Screen name="AddTransaction" component={AddTransactionScreen} />
          <Stack.Group
            screenOptions={{
              presentation: 'transparentModal',
              animation: reduced ? 'none' : 'fade',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          >
            <Stack.Screen name="GoalDetail" component={GoalDetailScreen} />
            <Stack.Screen name="AddGoal" component={AddGoalScreen} />
            <Stack.Screen name="AddBill" component={AddBillScreen} />
          </Stack.Group>
          <Stack.Screen name="Accounts" component={AccountsScreen} />
          <Stack.Screen name="Review" component={ReviewScreen} />
          <Stack.Screen name="Goals" component={GoalsScreen} />
          <Stack.Screen name="Bills" component={BillsScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </NavigationIndependentTree>
  )
}
