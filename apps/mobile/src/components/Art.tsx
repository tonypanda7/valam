import React, { useId } from 'react'
import { StyleSheet, View } from 'react-native'
import Svg, { Path, G, Circle, Rect, Defs, Pattern, LinearGradient, Stop, Mask } from 'react-native-svg'
import { BLUE, YELLOW } from '../theme/color'
import { useTheme } from '../theme/ThemeContext'

// Native vector paths and repeat intervals from the supplied Valam artwork.
const rotations = [0, 90, 180, 270]
function Blossom({ color }: { color: string }) {
  return (
    <G fill={color}>
      {rotations.map((a) => (
        <Path
          key={a}
          transform={`rotate(${a})`}
          d="M0-3C-5-7-4-12 0-16C4-12 5-7 0-3ZM-2-4C-8-3-10-7-10-10C-6-10-3-8-2-4ZM2-4C8-3 10-7 10-10C6-10 3-8 2-4Z"
        />
      ))}
      <Circle r={2.2} />
    </G>
  )
}
export function Flower({ size = 18, color = BLUE }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="-18 -18 36 36">
      <Blossom color={color} />
    </Svg>
  )
}
function Cross() {
  return (
    <G fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round">
      {rotations.map((a) => (
        <Path key={a} transform={`rotate(${a})`} d="M-7-11L0-4L7-11M-3-13L0-10L3-13" />
      ))}
      <Circle r={1} />
    </G>
  )
}
type Textile =
  'page' | 'profile' | 'entry' | 'banner' | 'calendar' | 'pot' | 'done' | 'dots' | 'whiteDots'
export function Textile({ kind }: { kind: Textile }) {
  const { dark } = useTheme()
  const id = 'v' + useId().replace(/[^a-z0-9]/gi, '')
  const dots = kind === 'dots' || kind === 'whiteDots'
  const cross = kind === 'page' || kind === 'profile'
  const entry = kind === 'entry'
  const size = dots ? 18 : cross ? 72 : entry ? 80 : 64
  const horizontal = entry || kind === 'banner' || kind === 'profile'
  const [start, end, offset] = {
    page: [0.11, 0, 0],
    profile: [0, 0.03, 0.6],
    entry: [0, 0.65, 0.45],
    banner: [0, 0.096, 0.38],
    calendar: [0.154, 0.099, 0],
    pot: [0.054, 0.015, 0],
    done: [0.3, 0.3, 0],
    dots: [1, 1, 0],
    whiteDots: [1, 1, 0],
  }[kind]
  if (kind === 'calendar' && dark) return null
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, kind === 'page' && { height: 230, bottom: undefined }]}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern
            id={id}
            patternUnits="userSpaceOnUse"
            width={size}
            height={size}
            x={entry ? '100%' : 0}
            y={entry ? -52 : 0}
          >
            {dots ? (
              <Circle cx={9} cy={9} r={2.2} fill={kind === 'whiteDots' ? 'white' : BLUE} />
            ) : (
              [0, 1].map((i) => {
                const at = size / 4 + (i * size) / 2
                return (
                  <G
                    key={i}
                    transform={`translate(${at + (size === 64 ? 1 : 0)} ${at + (size === 64 ? 2 : 0)})`}
                  >
                    {cross ? (
                      <Cross />
                    ) : (
                      <>
                        <G transform="translate(1 1.5)" opacity={0.45}>
                          <Blossom color="#04245c" />
                        </G>
                        <G transform="translate(-.7 -.9)" opacity={entry ? 0.5 : 1}>
                          <Blossom color="white" />
                        </G>
                        <Blossom color={kind === 'calendar' ? '#8fb0ee' : YELLOW} />
                      </>
                    )}
                  </G>
                )
              })
            )}
          </Pattern>
          <LinearGradient
            id={id + 'fade'}
            x1="0%"
            y1="0%"
            x2={horizontal ? '100%' : '0%'}
            y2={horizontal ? '0%' : '100%'}
          >
            <Stop offset={offset} stopColor="#fff" stopOpacity={start} />
            <Stop offset={1} stopColor="#fff" stopOpacity={end} />
          </LinearGradient>
          <Mask id={id + 'mask'}>
            <Rect width="100%" height="100%" fill={`url(#${id}fade)`} />
          </Mask>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} mask={`url(#${id}mask)`} />
      </Svg>
    </View>
  )
}

const splashRows: [number, number[], string][] = [
  [14, [100, 314], '#7fa0d0'],
  [100, [208], '#7fa0d0'],
  [206, [100, 314], '#b4c6a6'],
  [311, [0, 208], '#eeee8c'],
  [420, [100, 314], '#b4c6a6'],
  [525, [0, 208, 393], '#7fa0d0'],
  [632, [100, 314], '#7fa0d0'],
  [737, [0, 208, 393], '#b4c6a6'],
  [840, [100, 314], '#eeee8c'],
]
export function SplashArt() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 393 852" preserveAspectRatio="xMidYMid slice">
        {splashRows.map(([y, xs, color]) =>
          xs.map((x) => (
            <G key={x + '-' + y} transform={`translate(${x} ${y})`} fill={color} opacity={0.65}>
              {rotations.map((a) => (
                <G key={a} transform={`rotate(${a})`}>
                  <Path
                    d="M0-9Q3-9 9-1Q10 0 9 1Q3 9 0 9Q-3 9-9 1Q-10 0-9-1Q-3-9 0-9Z"
                    transform="translate(0 -19)"
                  />
                  <Circle cy={-19} r={2.2} fill="#fff" />
                  <Path
                    d="M8-17Q14-13 17-8"
                    fill="none"
                    stroke={color}
                    strokeWidth={3.5}
                    strokeLinecap="round"
                  />
                </G>
              ))}
            </G>
          )),
        )}
      </Svg>
    </View>
  )
}
const artwork = {
  limits:
    'M42 30h36M46 30c2 8-1 12-6 15C24 54 20 66 24 80c5 18 19 27 36 27s31-9 36-27c4-14 0-26-16-35-5-3-8-7-6-15M25 66q35 12 70 0M30 82l8-7 8 8 7-8 8 8 7-8 8 8 8-7M52 17q4-9 8 0t8 0',
  bills:
    'M18 68q42 14 84 0-6 34-42 36-36-2-42-36zM40 80l6 8 7-8 7 9 7-9 7 8 6-8M60 68C42 56 52 40 62 20c-2 16 20 30-2 48M60 62c-6-6-2-12 2-20M24 34l-8-6M96 34l8-6M30 112h60',
  goals:
    'M70 8l32 36-40 34-32-38zM70 8l-8 70M30 40q40-14 72 4M62 78l-6 12 14-2zM59 90c-10 10 8 14-6 22s-26-6-40 6M14 24q10-6 20 0M92 80q8-4 16 0',
}
export type PlanKind = keyof typeof artwork
export function Illustration({ kind, size, color }: { kind: PlanKind; size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120">
      <Path
        d={artwork[kind]}
        fill="none"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}
