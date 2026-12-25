import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import type { Bill, Transaction } from '../types/ledger'
import { Button } from './ui'
import { money } from '../utils/currency'
import { longDate } from '../utils/dates'

/** The itemised bill shown inside an expense, with printing. */
export function BillView({ tx, bill }: { tx: Transaction; bill: Bill }) {
  const [printing, setPrinting] = useState(false)
  const m = (v: number) => money(v, bill.currency)

  const print = () => {
    setPrinting(true)
    // Let the portal render, then open the native dialog.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const done = () => { setPrinting(false); window.removeEventListener('afterprint', done) }
      window.addEventListener('afterprint', done)
      window.print()
    }))
  }

  return (
    <section className="card mt-3 p-4" aria-label="Bill">
      <div className="flex items-center justify-between">
        <p className="eyebrow">Bill · {bill.items.length} {bill.items.length === 1 ? 'item' : 'items'}</p>
        <Button size="sm" variant="ghost" onClick={print}><Printer size={14} /> Print</Button>
      </div>
      <ul className="divide-y divide-line">
        {bill.items.map((i, at) => (
          <li key={at} className="flex justify-between gap-4 py-2.5 text-[14px]">
            <span className="min-w-0"><span className="block font-medium">{i.name}</span><span className="tnum text-[12px] text-muted">{i.qty} × {m(i.price)}</span></span>
            <span className="tnum whitespace-nowrap font-semibold">{m(i.amount)}</span>
          </li>
        ))}
      </ul>
      <dl className="tnum border-t border-line pt-2 text-[14px]">
        {bill.tax > 0 && <Line k="Tax" v={m(bill.tax)} />}
        {bill.discount > 0 && <Line k="Discount" v={`−${m(bill.discount)}`} />}
        <div className="flex justify-between py-1 text-[16px] font-semibold"><dt>Total</dt><dd>{m(bill.total)}</dd></div>
      </dl>
      {Math.abs(bill.total - tx.amount) > 0.005 && <p className="mt-1 text-[12px] text-neg">The expense amount was changed after this bill was saved.</p>}
      {printing && createPortal(<BillDocument tx={tx} bill={bill} />, document.getElementById('print-root')!)}
    </section>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between py-1 text-muted"><dt>{k}</dt><dd>{v}</dd></div>
}

function BillDocument({ tx, bill }: { tx: Transaction; bill: Bill }) {
  const m = (v: number) => money(v, bill.currency)
  const line = '1px solid #DAD6CA'
  const right = { padding: '7px 0', textAlign: 'right' as const }
  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', color: '#17211D', fontSize: 12, lineHeight: 1.45 }}>
      <div style={{ borderBottom: '2px solid #174C3B', paddingBottom: 12 }}>
        <div style={{ letterSpacing: '.28em', fontWeight: 700, fontSize: 11, color: '#174C3B' }}>KENLEDGER</div>
        <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>{bill.shop}</div>
        <div style={{ color: '#6B716B' }}>{longDate(tx.date)}</div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 18 }}>
        <thead>
          <tr style={{ borderBottom: '1.5px solid #17211D', color: '#6B716B', fontSize: 10 }}>
            <th style={{ padding: '7px 0', textAlign: 'left' }}>Item</th><th style={right}>Qty</th><th style={right}>Price</th><th style={right}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((i, at) => (
            <tr key={at} style={{ borderBottom: line }}>
              <td style={{ padding: '7px 0' }}>{i.name}</td><td style={right}>{i.qty}</td><td style={right}>{m(i.price)}</td><td style={right}>{m(i.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {bill.tax > 0 && <tr><td colSpan={3} style={right}>Tax</td><td style={right}>{m(bill.tax)}</td></tr>}
          {bill.discount > 0 && <tr><td colSpan={3} style={right}>Discount</td><td style={right}>−{m(bill.discount)}</td></tr>}
          <tr style={{ fontWeight: 700, fontSize: 14 }}><td colSpan={3} style={right}>Total</td><td style={right}>{m(bill.total)}</td></tr>
        </tfoot>
      </table>
    </div>
  )
}
