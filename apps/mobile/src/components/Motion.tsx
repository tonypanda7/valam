import React, { useEffect, useRef, useState, createContext, useContext } from 'react'
import { AccessibilityInfo, Animated, Easing, Platform, ViewStyle, StyleProp } from 'react-native'

const ReduceMotion = createContext(true)
export const useReducedMotion = () => useContext(ReduceMotion)
export function MotionPreference({ children }: React.PropsWithChildren) {
  const [reduced, set] = useState(true)
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const query = window.matchMedia('(prefers-reduced-motion: reduce)')
      const update = () => set(query.matches)
      update()
      query.addEventListener('change', update)
      return () => query.removeEventListener('change', update)
    }
    AccessibilityInfo.isReduceMotionEnabled().then(set)
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', set)
    return () => subscription.remove()
  }, [])
  return <ReduceMotion.Provider value={reduced}>{children}</ReduceMotion.Provider>
}

// Only animate presentation. Changing content never delays the associated action.
export function Reveal({
  children,
  style,
  rise = 6,
}: React.PropsWithChildren<{ style?: StyleProp<ViewStyle>; rise?: number }>) {
  const reduced = useReducedMotion()
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current
  useEffect(() => {
    if (reduced) {
      progress.setValue(1)
      return
    }
    const motion = Animated.timing(progress, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    })
    motion.start()
    return () => motion.stop()
  }, [progress, reduced])
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [rise, 0] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  )
}
