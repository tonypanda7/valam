import { Action, Label, layout } from './components/Design'
import { Flower } from './components/Art'
import { Reveal, useReducedMotion } from './components/Motion'
import { BLUE, YELLOW } from './theme/color'
import { useState, useEffect, useRef } from 'react'
import {
  View,
  ScrollView,
  TextInput,
  Pressable,
  Platform,
  PermissionsAndroid,
  Switch,
} from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { syncPreference, type RawSms } from './hooks/useDailySync'
import { requireOptionalNativeModule } from 'expo'
import { randomUUID, digestStringAsync, CryptoDigestAlgorithm } from 'expo-crypto'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getDocumentAsync } from 'expo-document-picker'
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
} from 'expo-audio'
import { Check, Wallet, Landmark, Mic } from 'lucide-react-native'
import { Entry, money, paise, Profile, request, Summary, signed } from './data'
import { readBinary, readCsv } from './device'
import { isBankAlert } from '../../api/src/sms/filter'
import { Button, Field, Item, Link, Note, T, useUI } from './ui'

type Done = { done: (message: string) => void }
export function useTask() {
  const [error, report] = useState(''),
    [pending, wait] = useState(false)
  async function run(fn: () => Promise<void>) {
    if (pending) return
    report('')
    wait(true)
    try {
      await fn()
    } catch (e) {
      report((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return { error, pending, run }
}
export function Choices({
  items,
  value,
  set,
}: {
  items: string[]
  value: string
  set: (v: string) => void
}) {
  const { s, colors } = useUI()
  return (
    <View style={[s.row, { flexWrap: 'wrap', marginVertical: 12 }]}>
      {items.map((v) => (
        <Pressable
          key={v}
          onPress={() => set(v)}
          style={{
            backgroundColor: v === value ? YELLOW : colors.muted,
            paddingHorizontal: 10,
            minHeight: 44,
            justifyContent: 'center',
            alignItems: 'center',
            flexGrow: 1,
            borderRadius: 12,
          }}
        >
          <T
            style={{
              color: v === value ? BLUE : colors.foreground,
              fontWeight: v === value ? '600' : '300',
              fontSize: 15,
            }}
          >
            {v}
          </T>
        </Pressable>
      ))}
    </View>
  )
}
export function Rows({ rows, open }: { rows: Entry[]; open?: (row: Entry) => void }) {
  const { s } = useUI()
  const [limit, more] = useState(40)
  return rows.length ? (
    <>
      {rows.slice(0, limit).map((r) => (
        <Item
          key={r.id || r.reference}
          icon={r.source === 'Cash' ? Wallet : Landmark}
          title={r.merchant}
          hint={`${r.day || paymentDate(r)} · ${r.source}${r.verified ? ' ✓' : ''} · ${r.category}${r.note ? ` · ${r.note}` : ''}${r.pairs?.length ? ' · Linked' : ''}`}
          value={(r.paise > 0 ? '+' : '−') + money(r.paise)}
          action={open ? () => open(r) : undefined}
        />
      ))}
      {rows.length > limit && <Link label="Show more" action={() => more(limit + 40)} />}
    </>
  ) : (
    <T style={[s.sub, { marginVertical: 15 }]}>No matching payments.</T>
  )
}
function Voice({ fill }: { fill: (t: string) => void }) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY)
  const [live, set] = useState(false)
  const { pending, run, error } = useTask()
  return (
    <>
      <Note value={error} />
      <Button
        icon={Mic}
        label={live ? 'Finish recording' : pending ? 'Working…' : 'Speak'}
        disabled={pending}
        action={() =>
          run(async () => {
            if (!live) {
              if (!(await AudioModule.requestRecordingPermissionsAsync()).granted)
                throw Error('Allow microphone access.')
              await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
              await recorder.prepareToRecordAsync()
              recorder.record({ forDuration: 25 })
              set(true)
              return
            }
            set(false)
            await recorder.stop()
            await setAudioModeAsync({ allowsRecording: false })
            if (!recorder.uri) throw Error('No recording.')
            const audio = await readBinary(recorder.uri)
            fill(
              (
                await request<{ text: string }>('voice/transcribe', 'POST', {
                  audio,
                  web: Platform.OS === 'web',
                })
              ).text,
            )
          })
        }
      />
    </>
  )
}
export function Cash({ done, profile }: Done & { profile: Profile }) {
  const [value, amount] = useState(''),
    [merchant, describe] = useState(''),
    [kind, choose] = useState('Expense'),
    [category, select] = useState('Food')
  const [sourceKey] = useState(() => randomUUID())
  const { run, pending, error } = useTask()
  const income = kind === 'Income'
  return (
    <>
      {profile.settings.voice && (
        <Voice
          fill={(text) => {
            amount(text.replace(/,/g, '').match(/\d+(?:\.\d+)?/)?.[0] ?? '')
            describe(text)
            choose(/received|income|வரவு|आय/i.test(text) ? 'Income' : 'Expense')
          }}
        />
      )}
      <Choices items={['Expense', 'Income']} value={kind} set={choose} />
      <Field
        label="Amount in rupees"
        keyboardType="decimal-pad"
        placeholder="0.00"
        value={value}
        onChangeText={amount}
      />
      <Field label="Description" value={merchant} placeholder="Campus café" onChangeText={describe} />
      {!income && (
        <Choices
          items={['Food', 'Transport', 'Shopping', 'Health', 'Bills', 'Other']}
          value={category}
          set={select}
        />
      )}
      <Note value={error} />
      <Button
        label={income ? 'Save income' : 'Save expense'}
        icon={Check}
        disabled={pending}
        action={() =>
          run(async () => {
            await request('ledger/cash', 'POST', {
              merchant,
              sourceKey,
              category: income ? 'Income' : category,
              paise: paise(value) * (income ? 1 : -1),
            })
            done('Cash entry saved.')
          })
        }
      />
    </>
  )
}
type Preview = Entry & { match?: string; candidates: Entry[]; reference: string }
type SyncState = { running: boolean; success: number; skipped: number; failed: number; reviews?: Preview[] }
const paymentDate = (r: Entry) => new Date(Date.parse(r.recordedAt) + 19800000).toISOString().slice(0, 10)
const paymentLabel = (r: Entry) => [r.merchant, paymentDate(r), `•• ${r.account}`, r.reference].filter(Boolean).join(' · ')
function SmsSync({ profile }: { profile: Profile }) {
  const { s } = useUI()
  const [daily, setDaily] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'android')
      void SecureStore.getItemAsync(syncPreference(profile.id)).then((v) => setDaily(v === '1'))
  }, [profile.id])
  const [sms, paste] = useState('')
  const { run, error, pending } = useTask()
  const client = useQueryClient()
  const key = ['sms-status', profile.email]
  const status = useQuery({
    queryKey: key,
    queryFn: async () => {
      const state = await request<SyncState>('sms/status')
      if (client.getQueryData<SyncState>(key)?.running)
        void client.invalidateQueries({ queryKey: ['ledger'] })
      return state
    },
    refetchInterval: (q) => (q.state.data?.running ? 4000 : false),
  })
  const job = status.data
  async function submit(messages: RawSms[]) {
    const bank = messages.filter((m) => isBankAlert(m.sender, m.smsBody))
    if (!bank.length) throw Error('No matching bank alerts. Check the sender ID and SMS permission.')
    const result = await request<SyncState>('sms/sync', 'POST', { messages: bank })
    client.setQueryData(key, { ...job, ...result })
    await status.refetch()
  }
  async function sync() {
    const native = requireOptionalNativeModule<{ inbox: () => Promise<RawSms[]> }>('BankAlerts')
    if (!native?.inbox) throw Error('Install the updated Android APK to sync your inbox.')
    if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS)) !== 'granted')
      throw Error('Allow SMS access in Android Settings to sync.')
    await submit(await native.inbox())
  }
  return (
    <>
      <T style={s.sub}>
        Sync the last 90 days. Valam reads bank alerts with rules first. Sarvam handles
        unclear alerts and helps categorize payments.
      </T>
      {job && (
        <View style={[s.card, { marginVertical: 16 }]}>
          <T style={s.bold}>{job.running ? 'Syncing · you can leave this screen' : 'Last sync'}</T>
          <T>
            {job.success} imported · {job.skipped} skipped · {job.failed} failed
          </T>
          {!!job.failed && <T style={s.sub}>Check the server’s SMS model connection, then retry.</T>}
        </View>
      )}
      <Note value={error || status.error?.message || ''} />
      {job?.reviews?.map(alert => (
        <View key={alert.id} style={[s.card, { marginVertical: 10 }]}>
          <T style={s.bold}>{signed(alert.paise)} · {paymentLabel(alert)}</T>
          <T style={s.sub}>This SMS is not counted yet. Is it a statement payment?</T>
          {[...alert.candidates.map(c => ({ choice: c.id, label: paymentLabel(c) })),
            { choice: 'new', label: 'Keep separate' }].map(({ choice, label }) => (
            <Link key={choice} label={label} action={() => run(async () => {
              await request('sms/resolve', 'POST', { id: alert.id, choice })
              await status.refetch()
              await client.invalidateQueries({ queryKey: ['ledger'] })
            })} />
          ))}
        </View>
      ))}
      {Platform.OS === 'android' ? (
        <>
          <Button
            label={job?.running ? 'Syncing…' : 'Sync bank SMS'}
            disabled={!job || pending || job.running}
            action={() => run(sync)}
          />
          <View style={[s.between, { marginVertical: 14 }]}>
            <T style={[s.sub, { flex: 1 }]}>
              Sync matching alerts with Sarvam when you open Valam after your daily review time.
            </T>
            <Switch
              value={daily}
              disabled={pending}
              onValueChange={(value) =>
                run(async () => {
                  if (value && !profile.reviewTime)
                    throw Error('Set your daily review time in Settings first.')
                  if (
                    value &&
                    (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS)) !==
                      'granted'
                  )
                    throw Error('Allow SMS access for daily sync.')
                  await SecureStore.setItemAsync(syncPreference(profile.id), value ? '1' : '0')
                  setDaily(value)
                })
              }
            />
          </View>
        </>
      ) : (
        <>
          <Field
            label="Bank alerts · one per line"
            multiline
            style={[s.input, { height: 160 }]}
            value={sms}
            onChangeText={paste}
            placeholder="[AD-CANBNK-S] Acct XXX862 Dr. INR 65.00"
          />
          <Button
            label="Sync pasted alerts"
            disabled={!job || pending || job.running}
            action={() =>
              run(async () => {
                const messages = await Promise.all(
                  sms
                    .trim()
                    .split(/\n+/)
                    .map(async (line) => {
                      const match = line.trim().match(/^\[([^\]]+)\]\s*(.+)$/)
                      if (!match) throw Error('Start each alert with its sender, e.g. [AD-CANBNK-S].')
                      return {
                        sender: match[1],
                        smsBody: match[2],
                        smsId: await digestStringAsync(CryptoDigestAlgorithm.SHA256, line),
                        timeStamp: Date.now(),
                      }
                    }),
                )
                await submit(messages)
              })
            }
          />
        </>
      )}
    </>
  )
}
export function Statement({
  done,
  profile,
  initial = 'PDF',
}: Done & { profile: Profile; initial?: string }) {
  const { s } = useUI()
  const [account, change] = useState(''),
    [kind, mode] = useState(initial),
    [locked, setLocked] = useState(''),
    [password, unlock] = useState('')
  const client = useQueryClient()
  const [preview, set] = useState<{ rows: Preview[]; account: string; bank?: string; data?: string; kind: string; preview?: string; engine?: string }>(),
    [choices, pick] = useState<Record<string, string>>({})
  const { run, pending, error } = useTask()
  async function load() {
    let data = locked
    if (!data) {
      const result = await getDocumentAsync({
        type:
          kind === 'CSV' ? ['text/csv', 'text/plain', 'application/vnd.ms-excel'] : 'application/pdf',
      })
      if (result.canceled) return
      const file = result.assets[0]
      if ((file.size || 0) > 5000000) throw Error('Choose a file under 5 MB.')
      data = kind === 'CSV' ? await readCsv(file.uri) : await readBinary(file.uri)
    }
    const result = await request<{ rows: Preview[]; account: string; bank?: string; preview?: string; engine?: string }>('imports', 'POST', {
      account: kind === 'CSV' ? account : undefined,
      data,
      kind,
      local: !profile.settings.documents,
      password,
    }).catch((e) => {
      if (kind === 'PDF' && e.message.includes('PDF password')) setLocked(data)
      throw e
    })
    setLocked('')
    unlock('')
    pick({})
    set({
      ...result,
      data: result.preview ? undefined : data,
      kind,
    })
  }
  if (preview) {
    const matches = preview.rows.filter((r) => r.match).length
    const review = preview.rows.filter((r) => r.candidates.length > 0)
    return (
      <>
        <T style={s.title}>Review {preview.rows.length} entries</T>
        {!!preview.engine && <T style={s.sub}>{preview.engine}</T>}
        <T style={s.sub}>
          {preview.bank} •• {preview.account} · {matches} matched · {review.length} to review ·{' '}
          {preview.rows.length - matches - review.length} new
        </T>
        {review.map((r) => (
          <View key={r.reference} style={[s.card, { marginTop: 12 }]}>
            <T style={s.bold}>
              {r.merchant} · {signed(r.paise)} · {paymentDate(r)} · {r.reference}
            </T>
            <T>Same payment as an SMS?</T>
            {r.candidates.map((c) => (
              <Link
                key={c.id}
                label={`${choices[r.reference] === c.id ? '✓ ' : ''}${paymentLabel(c)}`}
                action={() => pick({ ...Object.fromEntries(Object.entries(choices).filter(([, id]) => id !== c.id)), [r.reference]: c.id })}
              />
            ))}
            <Link
              label={(choices[r.reference] === 'new' ? '✓ ' : '') + 'Keep separate'}
              action={() => pick({ ...choices, [r.reference]: 'new' })}
            />
          </View>
        ))}
        <Rows rows={preview.rows} />
        <Note value={error} />
        <Button
          label="Confirm import"
          disabled={pending || review.some((r) => !choices[r.reference])}
          action={() =>
            run(async () => {
              const saved = await request<{ added: number; existing: number }>('imports', 'POST', {
                account: preview.account,
                data: preview.data,
                preview: preview.preview,
                local: !profile.settings.documents,
                kind: preview.kind,
                password: preview.preview ? undefined : password,
                confirm: true,
                choices,
              })
              done(`${saved.added} added · ${saved.existing} matched`)
            })
          }
        />
        <Link label="Discard preview" action={() => set(undefined)} />
      </>
    )
  }
  return (
    <>
      <Choices
        items={['PDF', 'CSV', 'SMS']}
        value={kind}
        set={(v) => {
          mode(v)
          setLocked('')
          unlock('')
        }}
      />
      {kind === 'SMS' ? (
        <SmsSync profile={profile} />
      ) : (
        <>
          <T style={[s.sub, { marginBottom: 16 }]}>
            {kind === 'PDF'
              ? profile.settings.documents
                ? 'Valam reads the PDF locally first. Sarvam checks unclear names and reads scans or unsupported layouts.'
                : 'Local text extraction is active. Enable Sarvam to read scanned statements and label transactions.'
              : 'Oldest first: Date, Description, Reference, Debit, Credit, Balance. Use YYYY-MM-DD. ' +
                (profile.settings.documents ? 'Sarvam checks unclear names.' : '')}
          </T>
          {(kind === 'PDF' || kind === 'CSV') && (
            <View style={[s.between, { marginBottom: 16 }]}>
              <T style={s.bold}>Sarvam fallback</T>
              <Switch disabled={pending} value={profile.settings.documents} onValueChange={documents => run(async () => {
                const updated = await request<Profile>('account', 'PATCH', { settings: { ...profile.settings, documents } })
                client.setQueryData(['profile'], updated)
              })} />
            </View>
          )}
          {kind === 'CSV' && <Field
            label="Last four account digits"
            maxLength={4}
            keyboardType="number-pad"
            value={account}
            onChangeText={change}
          />}
          {!!locked && (
            <>
              <Field label="PDF password" secureTextEntry value={password} onChangeText={unlock} />
              <Link
                label="Choose another PDF"
                action={() => {
                  setLocked('')
                  unlock('')
                }}
              />
            </>
          )}
          <Note value={error} />
          <Button
            label={
              pending
                ? kind === 'PDF' && profile.settings.documents ? 'Extracting and checking…' : 'Reading…'
                : locked
                  ? 'Unlock statement'
                  : `Choose ${kind}`
            }
            disabled={pending || (kind === 'CSV' && !/^\d{4}$/.test(account))}
            action={() => run(load)}
          />
        </>
      )}
    </>
  )
}
export function Activity({
  data,
  profile,
  ask,
  open,
}: {
  data: Summary
  profile: Profile
  ask: boolean
  open: (r: Entry) => void
}) {
  const { s, colors } = useUI()
  const [query, set] = useState(''),
    [filter, select] = useState('All'),
    [expanded, expand] = useState(false),
    [from, start] = useState(''),
    [until, end] = useState(''),
    [direction, choose] = useState('Both'),
    [account, change] = useState('')
  type Reply = {
    answer: string
    rows: Entry[]
    groups: Record<string, number>
    filters: { from: string; to: string; category?: string; merchant?: string }
  }
  const [history, append] = useState<{ question: string; result: Reply }[]>([])
  const [waiting, waitFor] = useState('')
  const [voice, toggleVoice] = useState(false)
  const [details, expandReply] = useState<number | null>(null)
  const [showError, displayError] = useState(false)
  const messages = useRef<ScrollView>(null)
  const reduced = useReducedMotion()
  const player = useAudioPlayer()
  const { run, pending, error } = useTask()
  useEffect(() => {
    if (ask) messages.current?.scrollToEnd({ animated: !reduced })
  }, [history, waiting, ask, reduced])
  const search = (question: string) => {
    if (!question.trim() || pending) return
    run(async () => {
      waitFor(question)
      displayError(true)
      set('')
      expandReply(null)
      try {
        const result = await request<Reply>('finance/query', 'POST', { question })
        append((previous) => [...previous, { question, result }])
      } catch (e) {
        set((draft) => draft || question)
        throw e
      } finally {
        waitFor('')
      }
    })
  }
  if (ask) {
    const bot = (size: number) => (
      <View
        style={[
          layout.center,
          { width: size, height: size, borderRadius: size / 2, backgroundColor: BLUE },
        ]}
      >
        <Flower size={(size * 2) / 3} color={YELLOW} />
      </View>
    )
    const mine = (question: string) => (
      <View
        style={{
          alignSelf: 'flex-end',
          maxWidth: '85%',
          paddingVertical: 12,
          paddingHorizontal: 16,
          borderRadius: 20,
          borderBottomRightRadius: 6,
          backgroundColor: colors.primary,
        }}
      >
        <Label style={{ lineHeight: 22, color: colors.primaryForeground }}>{question}</Label>
      </View>
    )
    return (
      <>
        <View style={[layout.row, { marginBottom: 20 }]}>
          {bot(44)}
          <View style={[layout.col, { flex: 1 }]}>
            <Label kind="bold">Valam AI</Label>
            <Label kind="small">Answers from your payments</Label>
          </View>
          {history.length > 0 && (
            <Action
              disabled={pending}
              onPress={() => {
                append([])
                expandReply(null)
                set('')
                displayError(false)
              }}
            >
              New chat
            </Action>
          )}
        </View>
        <ScrollView
          ref={messages}
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, gap: 12, paddingVertical: 8 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {!history.length && !waiting && (
            <View style={[layout.center, { flex: 1, gap: 16 }]}>
              {bot(96)}
              <Label kind="heading" style={{ textAlign: 'center' }}>
                Hi {profile.name.trim().split(/\s+/)[0] || 'there'}, what would you like to know?
              </Label>
            </View>
          )}
          {history.map(({ question, result }, i) => (
            <Reveal key={i} style={layout.section}>
              {mine(question)}
              <View
                style={{
                  alignSelf: 'flex-start',
                  maxWidth: '85%',
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  borderRadius: 20,
                  borderBottomLeftRadius: 6,
                  backgroundColor: colors.muted,
                }}
              >
                <Label style={{ lineHeight: 22 }}>{result.answer}</Label>
                <Action onPress={() => expandReply(i === details ? null : i)}>
                  {i === details ? 'Hide details' : 'View details ›'}
                </Action>
                {profile.settings.voice && (
                  <Link
                    label="Read aloud"
                    action={() =>
                      run(async () => {
                        displayError(true)
                        const { audio } = await request<{ audio: string }>('voice/speak', 'POST', {
                          text: result.answer,
                        })
                        player.replace({ uri: 'data:audio/wav;base64,' + audio })
                        player.play()
                      })
                    }
                  />
                )}
              </View>
              {details === i && (
                <View style={s.card}>
                  <T style={s.sub}>
                    {result.filters.from} – {result.filters.to} · {result.filters.category}{' '}
                    {result.filters.merchant}
                  </T>
                  {Object.entries(result.groups).map(([k, v]) => (
                    <View style={s.between} key={k}>
                      <T>{k}</T>
                      <T style={s.bold}>{money(v)}</T>
                    </View>
                  ))}
                  <Rows rows={result.rows} open={open} />
                </View>
              )}
            </Reveal>
          ))}
          {!!waiting && (
            <>
              {mine(waiting)}
              <Label kind="small">Thinking…</Label>
            </>
          )}
        </ScrollView>
        <View style={{ gap: 10, paddingTop: 28 }}>
          {showError && !!error && <Note value={error} />}
          {voice &&
            (profile.settings.voice ? (
              <Voice
                fill={(q) => {
                  set(q)
                  toggleVoice(false)
                }}
              />
            ) : (
              <T style={s.sub}>Enable voice in Profile to speak a question.</T>
            ))}
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {[
              'How much did I spend today?',
              'Food this month',
              'What bills are due?',
              'Spending this month',
              'Food spending last month',
              'இந்த மாத செலவு',
              'इस महीने का खर्च',
            ].map((q) => (
              <Pressable
                key={q}
                accessibilityRole="button"
                accessibilityHint={profile.settings.ai ? 'Sarvam search' : 'Local search'}
                disabled={pending}
                onPress={() => search(q)}
                style={[
                  layout.center,
                  {
                    backgroundColor: colors.muted,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    minHeight: 38,
                  },
                ]}
              >
                <Label kind="small" style={{ color: colors.foreground }}>
                  {q}
                </Label>
              </Pressable>
            ))}
          </ScrollView>
          <View
            style={[layout.row, { borderRadius: 28, padding: 6, gap: 6, backgroundColor: colors.muted }]}
          >
            <TextInput
              accessibilityLabel="Message"
              value={query}
              onChangeText={set}
              placeholder="Message Valam AI"
              placeholderTextColor={colors.mutedForeground}
              style={[layout.input, { flex: 1, minWidth: 0, color: colors.foreground, borderWidth: 0 }]}
              onSubmitEditing={() => search(query)}
              returnKeyType="send"
            />
            <Pressable
              style={layout.button}
              accessibilityLabel="Voice input"
              accessibilityRole="button"
              onPress={() => toggleVoice(!voice)}
            >
              <Mic size={18} color={colors.foreground} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={pending || !query.trim()}
              style={[layout.button, { backgroundColor: colors.primary }]}
              onPress={() => search(query)}
            >
              <Label style={{ fontSize: 20, lineHeight: 24, color: colors.primaryForeground }}>↑</Label>
            </Pressable>
          </View>
        </View>
      </>
    )
  }
  const filtered = data.rows.filter(
    (r) =>
      (filter === 'All' || filter === r.source || (filter === 'Verified' && r.verified)) &&
      (!from || r.day >= from) &&
      (!until || r.day <= until) &&
      (!account || r.account === account) &&
      (direction === 'Both' || (direction === 'Debit' ? r.paise < 0 : r.paise > 0)) &&
      [r.merchant, r.category, r.source, r.reference, r.note, r.day]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  )
  return (
    <>
      <Field
        label="Search transactions"
        value={query}
        onChangeText={set}
        placeholder="Merchant, category or reference"
      />
      <Choices items={['All', 'Cash', 'SMS', 'Statement', 'Verified']} value={filter} set={select} />
      <Link
        label={expanded ? 'Hide filters' : 'Date, direction & account'}
        action={() => expand(!expanded)}
      />
      {expanded && (
        <>
          <Choices items={['Both', 'Debit', 'Credit']} value={direction} set={choose} />
          <Field label="From" placeholder="YYYY-MM-DD" value={from} onChangeText={start} />
          <Field label="Through" placeholder="YYYY-MM-DD" value={until} onChangeText={end} />
          <Field
            label="Account suffix"
            keyboardType="number-pad"
            maxLength={4}
            value={account}
            onChangeText={change}
          />
          <Link
            label="Clear filters"
            action={() => {
              start('')
              end('')
              choose('Both')
              change('')
              select('All')
            }}
          />
        </>
      )}
      <T style={s.sub}>{filtered.length} records · tap to edit or link</T>
      <Rows rows={filtered} open={open} />
    </>
  )
}
