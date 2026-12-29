import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

// Layouts only; all payment data below is synthetic. Sources in README.
const layouts = [
  [
    'Indian Bank',
    'INDBNK',
    '20/06/26',
    'Post Date,Value Date,Details,Chq.No.,Debit,Credit,Balance',
    'Your A/c XX7101 debited Rs.250.50 on 20-Jun-2026 towards UPI. Avl Bal: Rs.749.50 -Indian Bank',
  ],
  [
    'YES Bank',
    'YESBNK',
    '20 Jun 2026',
    'Transaction Date,Value Date,Cheque No/Reference No,Description,Withdrawals,Deposits,Running Balance',
    'INR 250.50 spent on YES BANK Card XX7102 @UPI_TEST CAFE 20-06-2026 14:30:05. Avl Lmt INR 7,250.00',
  ],
  [
    'HDFC Bank',
    'HDFCBK',
    '20/06/26',
    'Txn Date,Narration,Withdrawals,Deposits,Closing Balance',
    'Rs.250.50 debited from a/c **7103 on 20-06-26. Info: UPI-TestCafe. Avl Bal: Rs.749.50',
  ],
  [
    'ICICI Bank',
    'ICICIB',
    '20.06.2026',
    'S No.,Cheque Number,Transaction Remarks,Date,Withdrawal Amount (INR),Deposit Amount (INR),Balance (INR)',
    'ICICI Bank Acct XX7104 debited for Rs 250.50 on 20-Jun-2026 on TestCafe. Avl Bal Rs.749.50. UPI:123456789012',
  ],
  [
    'Kotak Mahindra Bank',
    'KOTAKB',
    '20-Jun-2026',
    'Date,Narration,Chq/Ref No.,Withdrawal (Dr) / Deposit (Cr),Balance',
    'Sent Rs.250.50 from Kotak Bank AC XX7105 to testcafe@upi on 20-06-2026. Avl Bal: Rs.749.50',
  ],
]

// Small selectable-text PDF. Use the same source cells for CSV and PDF
// to catch differences in table geometry, field mapping and date handling.
function makePdf(lines) {
  const content = lines
    .flatMap((line, y) =>
      line.map(
        (text, x) =>
          text &&
          `BT /F1 8 Tf ${30 + x * 145} ${610 - y * 25} Td (${text.replace(/[()]/g, '\\$&')}) Tj ET`,
      ),
    )
    .join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 1100 700] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((obj, i) => {
    const pos = pdf.length
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`
    return `${String(pos).padStart(10, '0')} 00000 n \n`
  })
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${pdf.length}\n%%EOF`
  return Buffer.from(pdf).toString('base64')
}

export async function bankFormats(auth, memberId) {
  const require = createRequire(import.meta.url)
  const { Imports } = require('../apps/api/dist/imports.js')
  const { ledger } = require('../apps/api/dist/ledger.js')
  const { extractSms } = require('../apps/api/dist/sms/extract.js')
  const { syncSmsForUser, isSMS } = require('../apps/api/dist/sms/smsSyncService.js')
  const { bankFromSender } = require('../apps/api/dist/sms/banks.js')
  const { smsUpload } = require('../apps/api/dist/sms/upload.js')
  const imports = new Imports()
  for (const [i, [bank, code, date, header, body]] of layouts.entries()) {
    const account = String(7101 + i)
    const sender = `AD-${code}-S`
    assert.equal(bankFromSender(sender), bank)
    assert(isSMS(sender, body))
    const sms = extractSms(body)
    assert.deepEqual(
      [sms?.accountNumber, sms?.type, sms?.amount, sms?.balance],
      [account, 'EXPENSE', 25050, i === 1 ? null : 74950],
      bank,
    )
    const columns = header.split(',')
    const row = (credit) =>
      columns.map((col) => {
        if (/Date/.test(col)) return date
        if (/Details|Remarks|Description|Narration/.test(col))
          return credit ? 'SALARY' : 'CAFE ABBR'
        if (/S No/.test(col)) return credit ? '2' : '1'
        if (/Balance/.test(col)) return credit ? '849.50' : '749.50'
        if (/Withdrawal.*Deposit/.test(col)) return credit ? '100.00 Cr' : '250.50 Dr'
        if (/Withdrawal|Debit/.test(col)) return credit ? '' : '250.50'
        if (/Deposit|Credit/.test(col)) return credit ? '100.00' : ''
        return credit ? 'R2' : 'R1'
      })
    const lines = [[bank], [`Account Number: XX${account}`], columns, row(false), row(true)]
    const data = lines.map((l) => l.join(',')).join('\n')
    const pdfLines =
      code === 'KOTAKB'
        ? [...lines.slice(0, 3), [date, 'CAFE'], ['', 'ABBR', ...row(false).slice(2)], row(true)]
        : lines
    for (const [kind, source] of [
      ['PDF', makePdf(pdfLines)],
      ['CSV', data],
    ]) {
      const preview = await imports.upload(auth, { kind, data: source, local: true })
      assert.deepEqual([preview.bank, preview.account], [bank, account])
      assert.equal(preview.rows[0].merchant, 'CAFE ABBR')
      assert.deepEqual(
        preview.rows.map((r) => [r.paise, r.balance, r.timeSource]),
        [
          [-25050, 74950, 'date'],
          [10000, 84950, 'date'],
        ],
        bank,
      )
    }
    await assert.rejects(
      imports.upload(auth, {
        kind: 'CSV',
        automatic: true,
        data: data.replace('849.50', '849.51'),
      }),
      /balance/,
    )
    // Controlled variant: supply the same bank time on both sides, different
    // payees and references, and deliver the alert a day late.
    const timed = lines.map((line, n) =>
      n < 2 ? line : n === 2 ? [...line, 'Time'] : [...line, n === 3 ? '02:30:05 PM' : '14:31:05'],
    )
    const upload = () =>
      imports.upload(auth, {
        kind: 'CSV',
        automatic: true,
        data: timed.map((l) => l.join(',')).join('\n'),
      })
    const payload = smsUpload([
      {
        smsId: `9710${i}`,
        sender,
        smsBody: i === 1 ? body : body + ' 14:30:05',
        timeStamp: Date.parse('2026-06-21T05:00:00Z'),
      },
    ])
    assert.equal(payload.payments[0].amount, 25050, bank)
    const sync = () => syncSmsForUser(memberId, payload.payments)
    if (i % 2) {
      assert.equal((await upload()).added, 2)
      assert.equal((await sync()).skipped, 1)
    } else {
      assert.equal((await sync()).success, 1)
      assert.equal((await upload()).existing, 1)
    }
    assert.equal((await upload()).added, 0)
    const rows = (await ledger(memberId)).filter((r) => r.account === account)
    assert.equal(rows.length, 2)
    assert.equal(
      rows.reduce((sum, r) => sum + r.paise, 0),
      -15050,
    )
    const debit = rows.find((r) => r.paise < 0)
    assert.equal(debit.merchant, 'CAFE ABBR')
    assert.equal(debit.verified, true)
    assert.equal(debit.smsId, `9710${i}`)
    assert.equal(debit.recordedAt.toISOString(), '2026-06-20T09:00:05.000Z')
  }
  console.log('PASS five public bank layouts: PDF, CSV, SMS, balances and timed reconciliation')
}
