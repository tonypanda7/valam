import { Arch, Banner, BudgetPot } from './components/Planning'
import { Sheet } from './components/Sheet'
import { useState } from 'react'
import { View, Switch } from 'react-native'
import { Landmark, ReceiptText } from 'lucide-react-native'
import { Entry, Goal, money, paise, Profile, request, signed, Summary } from './data'
import { Button, Field, Item, Link, Note, T, useUI } from './ui'
import { Choices, useTask } from './Tools'
import { languages, locale, languageCodes, needsTranslation, readAloudSupported } from '../../api/src/shared/languages'
import { bankNames, bankNameFor } from '../../api/src/sms/banks'

type Data = { data: Summary }
function Toggle({ name, value, set }: { name: string; value: boolean; set: (v: boolean) => void }) {
  const { s } = useUI()
  return (
    <View style={[s.between, { marginVertical: 9 }]}>
      <T style={{ flex: 1 }}>{name}</T>
      <Switch value={value} onValueChange={set} />
    </View>
  )
}
export function Preferences({
  profile,
  save,
  logout,
}: {
  profile: Profile
  save: (p: Profile) => void
  logout: () => Promise<void>
}) {
  const { s } = useUI()
  const [settings, set] = useState(profile.settings),
    [erase, confirm] = useState(false)
  const { run, error, pending } = useTask()
  return (
    <>
      <T style={s.bold}>Answer language · 15 Indian languages + English</T>
      <Choices
        items={languageCodes.map((code) => languages[code][0])}
        value={languages[locale(settings.language)][0]}
        set={(name) => set({ ...settings, language: languageCodes.find((code) => languages[code][0] === name)! })}
      />
      {needsTranslation(locale(settings.language)) && (
        <T style={s.sub}>Ask uses Sarvam Translate for free-form questions and replies. With AI off, use the two local starter questions or ask in English.</T>
      )}
      {!readAloudSupported(locale(settings.language)) && (
        <T style={s.sub}>Read aloud is unavailable for this language.</T>
      )}
      <T style={s.sub}>Optional Sarvam services · choose what you share</T>
      <Toggle
        name="AI search, translation and category suggestions"
        value={settings.ai}
        set={(ai) => set({ ...settings, ai })}
      />
      <Toggle
        name="Voice, cash dictation and spoken totals"
        value={settings.voice}
        set={(voice) => set({ ...settings, voice })}
      />
      <Toggle
        name="Sarvam fallback for unreadable statement layouts"
        value={settings.documents}
        set={(documents) => set({ ...settings, documents })}
      />
      <Note value={error} />
      <Button
        label="Save preferences"
        disabled={pending}
        action={() => run(async () => save(await request('account', 'PATCH', { settings })))}
      />
      {erase ? (
        <View style={s.card}>
          <T>Delete this account, all entries, plans and imports permanently?</T>
          <Link label="Cancel" action={() => confirm(false)} />
          <Button
            label="Delete permanently"
            disabled={pending}
            action={() =>
              run(async () => {
                await request('account', 'DELETE')
                await logout()
              })
            }
          />
        </View>
      ) : (
        <Link label="Delete account" action={() => confirm(true)} />
      )}
    </>
  )
}
export function Insights({ data, profile }: Data & { profile: Profile }) {
  const { s, colors } = useUI()
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10)
  const month = today.slice(0, 7)
  const last = new Date(Date.parse(month + '-01') - 86400000).toISOString().slice(0, 7)
  const groups = new Map<string, number>()
  let previous = 0
  for (const r of data.rows) {
    if (r.day.startsWith(month) && r.net) groups.set(r.category, (groups.get(r.category) ?? 0) + r.net)
    if (r.day.startsWith(last)) previous += r.net
  }
  const due = data.plans.filter(
    (p) => p.kind === 'Bill' && !p.completed && Date.parse(p.due) - Date.parse(today) <= 604800000,
  )
  return (
    <>
      <View style={s.card}>
        <T style={s.bold}>Net spending · {month}</T>
        <T style={s.title}>{money(data.spent)}</T>
        <T>
          {money(data.gross)} paid · {money(data.gross - data.spent)} linked
        </T>
        <T style={s.sub}>Previous month · {money(previous)} in recorded spending</T>
      </View>
      <T style={[s.bold, { marginVertical: 16 }]}>By category</T>
      {[...groups]
        .sort((a, b) => b[1] - a[1])
        .map(([category, total]) => (
          <View key={category} style={{ gap: 8, marginBottom: 14 }}>
            <View style={s.between}>
              <T>{category}</T>
              <T>{money(total)}</T>
            </View>
            <View
              style={{
                backgroundColor: colors.primary,
                width: `${(100 * total) / data.spent}%`,
                height: 7,
                borderRadius: 4,
              }}
            />
          </View>
        ))}
      <T style={[s.bold, { marginVertical: 16 }]}>Notifications</T>
      {profile.monthlyLimit && data.spent >= profile.monthlyLimit * 0.8 ? (
        <T>Monthly budget · {Math.round((data.spent * 100) / profile.monthlyLimit)}% used</T>
      ) : (
        <T style={s.sub}>No monthly budget alert.</T>
      )}
      {due.length ? (
        due.map((p) => (
          <Item
            key={p.id}
            icon={ReceiptText}
            title={p.name}
            hint={`${p.due < today ? 'Overdue' : 'Due'} · ${p.due}`}
            value={money(p.amount)}
          />
        ))
      ) : (
        <T style={s.sub}>No bills due in the next week.</T>
      )}
    </>
  )
}
export function Coverage({ data, refresh, formOnly = false }: Data & Refresh & { formOnly?: boolean }) {
  const { s } = useUI()
  const [name, set] = useState(''),
    [suffix, change] = useState(''),
    [selected, select] = useState('')
  const { run, pending, error } = useTask()
  const form = (
    <>
      <Field
        label="Search bank name"
        hideLabel={formOnly}
        placeholder={formOnly ? 'Bank name' : undefined}
        value={name}
        onChangeText={set}
      />
      {(!formOnly || !!name) &&
        name !== bankNameFor(name) &&
        bankNames
          .filter(
            (bank) =>
              bank.toLowerCase().includes(name.trim().toLowerCase()) || bank === bankNameFor(name),
          )
          .slice(0, 5)
          .map((bank) => <Link key={bank} label={bank} action={() => set(bank)} />)}
      {!!name &&
        !bankNameFor(name) &&
        !bankNames.some((bank) => bank.toLowerCase().includes(name.trim().toLowerCase())) && (
          <T style={s.sub}>Bank not in the supported list.</T>
        )}
      <Field
        label="Last four digits"
        hideLabel={formOnly}
        placeholder={formOnly ? 'Last four digits' : undefined}
        maxLength={4}
        value={suffix}
        onChangeText={change}
        keyboardType="number-pad"
      />
      <Note value={error} />
      <Button
        label={
          formOnly && !data.accounts.some((a) => a.suffix === suffix)
            ? 'Add account'
            : 'Add or rename account'
        }
        disabled={pending || !bankNameFor(name) || !/^\d{4}$/.test(suffix)}
        action={() =>
          run(async () => {
            await request('imports/account', 'POST', { name, suffix })
            set('')
            change('')
            await refresh()
          })
        }
      />
    </>
  )
  if (formOnly) return form
  const bank = data.rows.filter((r) => r.source !== 'Cash')
  return (
    <>
      <View style={s.card}>
        <T style={s.title}>
          {bank.filter((r) => r.verified).length} of {bank.length}
        </T>
        <T>Bank entries backed by a statement</T>
        <T style={s.sub}>
          Coverage is based on imported records. Balances are snapshots, not live bank data.
        </T>
      </View>
      {data.accounts.map((a) => (
        <Item
          icon={Landmark}
          key={a.suffix}
          title={`${a.name} •• ${a.suffix}`}
          action={() => {
            set(bankNameFor(a.name) ?? '')
            change(a.suffix)
          }}
          value={a.balance === null ? '—' : signed(a.balance)}
          hint={
            a.asOf
              ? `As of ${a.asOf}${Date.now() - Date.parse(a.asOf) > 86400000 ? ' · stale' : ''}`
              : 'No statement balance'
          }
        />
      ))}
      <View style={{ height: 18 }} />
      {form}
      {data.history.map((h) => (
        <View key={h.id} style={{ gap: 5, marginTop: 20 }}>
          <T style={s.bold}>
            {h.kind} · •• {h.account} · {h.count} records
          </T>
          <T>
            {h.first} – {h.last}
          </T>
          <T style={s.sub}>
            {h.added} added · {h.matched} matched ·{' '}
            {h.checked ? 'Running balances checked' : 'Balances unverified'}
          </T>
          {selected === h.id ? (
            <View style={s.card}>
              <T>
                Remove this import and payments with no other source? Links to removed payments will be
                cleared.
              </T>
              <Button
                disabled={pending}
                label="Confirm removal"
                action={() =>
                  run(async () => {
                    await request('imports/remove', 'POST', { id: h.id })
                    select('')
                    await refresh()
                  })
                }
              />
              <Link label="Cancel" action={() => select('')} />
            </View>
          ) : (
            <Link label="Delete import" action={() => select(h.id)} />
          )}
        </View>
      ))}
    </>
  )
}
export function Detail({ data, row, done }: Data & { row: Entry; done: (message: string) => void }) {
  const { s } = useUI()
  const [merchant, name] = useState(row.merchant),
    [category, choose] = useState(row.category),
    [note, write] = useState(row.note ?? ''),
    [value, amount] = useState(String(Math.abs(row.paise) / 100)),
    [remember, set] = useState(false)
  const [kind, select] = useState('Reimbursement'),
    [credit, pick] = useState(''),
    [remove, confirm] = useState(false)
  const { run, error, pending } = useTask()
  const save = (remove = false) =>
    run(async () => {
      await request('ledger/edit', 'POST', {
        id: row.id,
        merchant,
        category,
        note,
        remember,
        remove,
        paise: Math.sign(row.paise) * paise(value),
      })
      done(remove ? 'Deleted cash entry.' : 'Saved changes.')
    })
  const link = (debit: string, credit: string, kind: string) =>
    run(async () => {
      await request('ledger/link', 'POST', { debit, credit, kind })
      done('Personal spending updated.')
    })
  const candidates = data.rows
    .filter((r) => r.income > 0 && r.income <= row.net && (kind !== 'Transfer' || r.income === row.net))
    .sort(
      (a, b) =>
        Math.abs(Date.parse(a.day) - Date.parse(row.day)) -
        Math.abs(Date.parse(b.day) - Date.parse(row.day)),
    )
  return (
    <>
      <T style={s.title}>{signed(row.paise)}</T>
      <T style={[s.sub, { marginVertical: 12 }]}>
        {row.day} · {row.source} {row.reference} {row.verified ? '· Statement verified' : ''}
      </T>
      {row.paise < 0 && (
        <View style={[s.card, { marginBottom: 14 }]}>
          <T style={s.bold}>Personal spending · {money(row.net)}</T>
          <T>
            {money(-row.paise)} paid − {money(-row.paise - row.net)} linked
          </T>
        </View>
      )}
      {row.pairs.map((p) => (
        <Link
          key={p.credit}
          label={`Unlink ${p.kind} · ${money(p.amount)} · ${data.rows.find((r) => r.id === (row.id === p.credit ? p.debit : p.credit))?.merchant}`}
          action={() => link(p.debit, p.credit, 'Unlink')}
        />
      ))}
      {row.narration && row.narration !== row.merchant && (
        <T style={s.sub}>Bank narration · {row.narration}</T>
      )}
      <Field label="Description" value={merchant} onChangeText={name} />
      {row.source === 'Cash' && (
        <Field label="Amount in rupees" keyboardType="decimal-pad" value={value} onChangeText={amount} />
      )}
      <Field label="Category" value={category} onChangeText={choose} />
      <Field label="Note" value={note} onChangeText={write} />
      {row.source !== 'Cash' && (
        <Toggle name="Remember category for this merchant" value={remember} set={set} />
      )}
      <Note value={error} />
      <Button label="Save entry" disabled={pending} action={() => save()} />
      {row.source === 'Cash' && (
        <Link
          label={remove ? 'Confirm deletion' : 'Delete cash entry'}
          action={() => (remove ? save(true) : confirm(true))}
        />
      )}
      {row.net > 0 && (
        <>
          <T style={[s.bold, { marginTop: 20 }]}>Link a credit</T>
          <Choices
            items={['Reimbursement', 'Refund', 'Transfer']}
            value={kind}
            set={(k) => {
              select(k)
              pick('')
            }}
          />
          <T style={s.sub}>
            {candidates.length
              ? 'Possible matches, nearest dates first. Only confirm payments you recognise.'
              : 'No eligible credits. Import or record the incoming payment first.'}
          </T>
          {candidates.map((c) => (
            <Item
              key={c.id}
              icon={ReceiptText}
              title={(credit === c.id ? '✓ ' : '') + c.merchant}
              hint={`${c.day} · ${c.source}`}
              value={money(c.paise)}
              action={() => pick(c.id)}
            />
          ))}
          {!!credit && (
            <Button
              label={`Confirm ${kind.toLowerCase()}`}
              disabled={pending}
              action={() => link(row.id, credit, kind)}
            />
          )}
        </>
      )}
    </>
  )
}
type Refresh = { refresh: () => Promise<void> }
function Progress({ goal, data, refresh, compact }: Data & Refresh & { goal: Goal; compact?: boolean }) {
  const { s, colors } = useUI()
  const [value, amount] = useState(''),
    [open, show] = useState(false)
  const { error, run, pending } = useTask()
  const budget = goal.kind === 'Budget',
    bill = goal.kind === 'Bill'
  const month = new Date(Date.now() + 19800000).toISOString().slice(0, 7)
  const saved = budget
    ? data.rows
        .filter((r) => r.day.startsWith(month) && r.category.toLowerCase() === goal.name.toLowerCase())
        .reduce((n, r) => n + r.net, 0)
    : goal.saved
  const act = (action: string) =>
    run(async () => {
      await request('ledger/plan', 'POST', {
        id: goal.id,
        action,
        amount: action === 'update' || (action === 'complete' && !bill) ? paise(value) : undefined,
      })
      await refresh()
      amount('')
      show(false)
    })
  const controls = (
    <View style={[s.card, { marginBottom: 12 }]}>
      <View style={s.between}>
        <T style={s.bold}>{goal.name}</T>
        <T>
          {bill ? '' : money(saved) + ' / '}
          {money(goal.amount)}
        </T>
      </View>
      {!bill && (
        <View style={{ backgroundColor: colors.border, height: 7, borderRadius: 4 }}>
          <View
            style={{
              width: `${Math.min(100, (saved * 100) / goal.amount)}%`,
              height: 7,
              backgroundColor: colors.primary,
              borderRadius: 4,
            }}
          />
        </View>
      )}
      <T style={s.sub}>
        {goal.kind} ·{' '}
        {goal.completed
          ? 'Paid'
          : budget
            ? saved > goal.amount
              ? 'Over budget'
              : 'This month'
            : bill
              ? `${goal.frequency} · due ${goal.due} · remind ${goal.reminder}d before`
              : saved >= goal.amount
                ? 'Reached'
                : goal.due || 'In progress'}
      </T>
      <Note value={error} />
      {open && budget && (
        <>
          <Field
            label="New budget in rupees"
            value={value}
            onChangeText={amount}
            keyboardType="decimal-pad"
          />
          <Button label="Update budget" disabled={pending} action={() => act('update')} />
        </>
      )}
      {open && (
        <>
          {!budget && !goal.completed && (
            <>
              {!bill && (
                <Field
                  label="Contribution in rupees"
                  value={value}
                  onChangeText={amount}
                  keyboardType="decimal-pad"
                />
              )}
              <Button
                label={bill ? 'Mark paid' : 'Save contribution'}
                disabled={pending}
                action={() => act('complete')}
              />
              <T style={s.sub}>Tracking only. Record actual payments separately.</T>
            </>
          )}
          <Link label="Remove plan" action={() => act('remove')} />
        </>
      )}
      {!compact && <Link label={open ? 'Close' : 'Manage'} action={() => show(!open)} />}
    </View>
  )
  if (!compact) return controls
  return (
    <>
      <Arch
        name={goal.name}
        fraction={goal.amount ? saved / goal.amount : 0}
        note={money(goal.amount - saved) + (goal.amount >= saved ? ' left' : ' over')}
        onPress={() => show(true)}
      />
      {open && (
        <Sheet title={goal.name} onClose={() => show(false)}>
          {controls}
        </Sheet>
      )}
    </>
  )
}
function Forecast({ data }: Data) {
  const { s } = useUI()
  const snapshots = data.accounts.filter((a) => a.balance !== null)
  const [balance, set] = useState(
      snapshots.length ? String(snapshots.reduce((n, a) => n + (a.balance ?? 0), 0) / 100) : '',
    ),
    [purchase, change] = useState('')
  const [result, show] = useState<{
    expected: number
    low: number
    high: number
    bills: number
    variable: number
  }>()
  const { run, pending, error } = useTask()
  return (
    <>
      <T style={[s.sub, { marginBottom: 15 }]}>
        30-day scenario. Update any statement snapshots before calculating. No future income assumed.
      </T>
      {snapshots.map((a) => (
        <T key={a.suffix} style={s.sub}>
          •• {a.suffix} · {signed(a.balance!)} as of {a.asOf} · not live
        </T>
      ))}
      <Field
        label="Starting balance in rupees"
        value={balance}
        onChangeText={(v) => {
          set(v)
          show(undefined)
        }}
        keyboardType="decimal-pad"
      />
      <Field
        label="What if I spend…"
        value={purchase}
        onChangeText={(v) => {
          change(v)
          show(undefined)
        }}
        placeholder="0"
        keyboardType="decimal-pad"
      />
      <Note value={error} />
      <Button
        label="Calculate forecast"
        disabled={pending}
        action={() =>
          run(async () =>
            show(
              await request('finance/forecast', 'POST', {
                balance: balance === '0' ? 0 : paise(balance),
                purchase: purchase && purchase !== '0' ? paise(purchase) : 0,
              }),
            ),
          )
        }
      />
      {result && (
        <View style={[s.card, { marginTop: 16 }]}>
          <T>Estimated balance in 30 days</T>
          <T style={s.title}>{signed(result.expected)}</T>
          <T>
            {signed(result.low)} – {signed(result.high)}
          </T>
          <T style={s.sub}>
            Last 30 days excluding Bills: {money(result.variable)} ±20%. Outstanding bills due by then:{' '}
            {money(result.bills)}. Estimates depend on imported coverage.
          </T>
        </View>
      )}
    </>
  )
}
export function Plan({
  mode,
  back,
  profile,
  data,
  refresh,
  saved,
}: Data &
  Refresh & {
    back: () => void
    mode: 'Plan' | 'Forecast' | 'Limits'
    profile: Profile
    saved: (p: Profile) => void
  }) {
  const { s } = useUI()
  const [tab, select] = useState(mode === 'Limits' ? 'Budget' : 'Overview'),
    [name, set] = useState(''),
    [value, amount] = useState(''),
    [due, date] = useState(''),
    [frequency, freq] = useState('Once'),
    [days, lead] = useState('1')
  const [limit, change] = useState(profile.monthlyLimit ? String(profile.monthlyLimit / 100) : '')
  const { run, error, pending } = useTask()
  const remaining = (profile.monthlyLimit || 0) - data.spent
  const [sheet, show] = useState<'budget' | 'new' | null>(null)
  const monthly = (
    <>
      {' '}
      <Field label="Monthly budget" value={limit} onChangeText={change} keyboardType="decimal-pad" />
      <Button
        label="Save budget"
        disabled={pending}
        action={() =>
          run(async () => saved(await request('account', 'PATCH', { monthlyLimit: paise(limit) })))
        }
      />
    </>
  )
  const create = (
    <>
      {' '}
      <Field
        label={tab === 'Budget' ? 'Category name' : `${tab} name`}
        value={name}
        onChangeText={set}
      />
      <Field label="Amount in rupees" value={value} onChangeText={amount} keyboardType="decimal-pad" />
      {tab !== 'Budget' && (
        <Field
          label={tab === 'Goal' ? 'Target date (optional)' : 'Due date'}
          placeholder="YYYY-MM-DD"
          value={due}
          onChangeText={date}
        />
      )}
      {tab === 'Bill' && (
        <>
          <Choices items={['Once', 'Monthly']} value={frequency} set={freq} />
          <Field
            label="Remind days before (mobile)"
            value={days}
            keyboardType="number-pad"
            onChangeText={lead}
          />
        </>
      )}
      <Button
        label={mode === 'Limits' ? 'Add limit' : `Add ${tab.toLowerCase()}`}
        disabled={pending}
        action={() =>
          run(async () => {
            await request('ledger/plan', 'POST', {
              action: 'create',
              kind: tab,
              name,
              amount: paise(value),
              due: tab === 'Budget' ? undefined : due || undefined,
              frequency,
              reminder: Number(days),
            })
            set('')
            amount('')
            date('')
            select(mode === 'Limits' ? 'Budget' : 'Overview')
            await refresh()
            show(null)
          })
        }
      />
    </>
  )
  if (mode === 'Limits') {
    const close = () => {
      change(profile.monthlyLimit ? String(profile.monthlyLimit / 100) : '')
      show(null)
    }
    const draft = Math.round(Number(limit) * 100)
    return (
      <View style={{ gap: 28 }}>
        <Banner kind="limits" onBack={back} onAdd={() => show('new')} />
        <View style={{ paddingHorizontal: 22 }}>
          <BudgetPot
            saved={profile.monthlyLimit ?? 0}
            amount={Number.isFinite(draft) ? draft : 0}
            spent={data.spent}
            change={change}
            dirty={draft !== (profile.monthlyLimit ?? 0)}
            edit={() => show('budget')}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, paddingHorizontal: 15 }}>
          {data.plans
            .filter((g) => g.kind === 'Budget')
            .map((g) => (
              <Progress compact key={g.id} goal={g} data={data} refresh={refresh} />
            ))}
        </View>
        {sheet && (
          <Sheet title={sheet === 'new' ? 'New limit' : 'Monthly budget'} onClose={close}>
            <Note value={error} />
            {sheet === 'new' ? create : monthly}
          </Sheet>
        )}
      </View>
    )
  }
  if (mode === 'Forecast') return <Forecast data={data} />
  return (
    <>
      {mode === 'Plan' && (
        <Choices items={['Overview', 'Budget', 'Goal', 'Bill', 'Forecast']} value={tab} set={select} />
      )}
      <Note value={error} />
      {tab === 'Forecast' ? (
        <Forecast data={data} />
      ) : tab === 'Overview' ? (
        <>
          {mode === 'Plan' && (
            <View style={[s.card, { marginBottom: 15 }]}>
              <T>
                {profile.monthlyLimit
                  ? remaining < 0
                    ? 'Over budget'
                    : 'Left this month'
                  : 'Spent this month'}
              </T>
              <T style={s.amount}>{money(profile.monthlyLimit ? remaining : data.spent)}</T>
              <T>
                {money(data.spent)} spent{' '}
                {profile.monthlyLimit ? `of ${money(profile.monthlyLimit)}` : ''}
              </T>
            </View>
          )}
          {monthly}
          <View style={{ height: 18 }} />
          {data.plans.map((g) => (
            <Progress key={g.id} goal={g} data={data} refresh={refresh} />
          ))}
        </>
      ) : null}
      {!['Overview', 'Forecast'].includes(tab) && create}
    </>
  )
}
