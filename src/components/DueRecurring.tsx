import { useState } from 'react'
import { Check, SkipForward } from 'lucide-react'
import type { Recurring } from '../types/ledger'
import { useLedger, useUi } from '../store/ledgerStore'
import { useFx } from '../store/fxStore'
import { Bubble, Button, SectionHead } from './ui'
import { dueNow, nextAfter } from '../services/planning'
import { currencyMeta, money, parseAmount } from '../utils/currency'
import { relativeDay } from '../utils/dates'

/** Recurring items waiting for a yes. Nothing is recorded until you confirm. */
export function DueRecurring() {
  const { data } = useLedger()
  const due = dueNow(data.records)
  if (!due.length) return null
  return (
    <>
      <SectionHead title={`Due now · ${due.length}`} />
      <div className="card divide-y divide-line">
        {due.map((r) => <DueRow key={`${r.id}-${r.nextDate}`} r={r} />)}
      </div>
    </>
  )
}

function DueRow({ r }: { r: Recurring }) {
  const { account, category, addTransaction, deleteTransaction, saveRecord } = useLedger()
  const { notify } = useUi()
  const { curOf } = useFx()
  const [amount, setAmount] = useState(String(r.amount))
  const acc = account(r.accountId)
  const cur = curOf(r.accountId)
  const n = parseAmount(amount)
  const next = { ...r, nextDate: nextAfter(r) }

  const add = () => {
    const tx = addTransaction({ type: r.type, amount: n, accountId: r.accountId, categoryId: r.categoryId, description: r.description, date: r.nextDate })
    saveRecord(next)
    notify(`${r.description} added · ${money(n, cur)}`, { label: 'Undo', run: () => { deleteTransaction(tx.id); saveRecord(r) } })
  }
  const skip = () => {
    saveRecord(next)
    notify(`${r.description} skipped`, { label: 'Undo', run: () => saveRecord(r) })
  }

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <Bubble size={38} color={category(r.categoryId)?.color}>{category(r.categoryId)?.icon ?? '🔁'}</Bubble>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{r.description}</p>
        <p className="truncate text-[12px] text-muted">
          {relativeDay(r.nextDate)} · {r.type === 'income' ? 'Income' : 'Expense'} · {acc ? acc.name : <a href="#/plan" className="text-neg underline">Choose an account</a>}
        </p>
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <label className="flex min-w-0 flex-1 items-center gap-1 rounded-xl bg-card-2 px-3 sm:w-32 sm:flex-none">
          <span className="text-[13px] text-muted">{currencyMeta(cur).symbol}</span>
          <input aria-label={`${r.description} amount`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ''))}
            className="tnum h-9 w-full min-w-0 bg-transparent text-[14px] outline-none" />
        </label>
        <Button size="sm" variant="soft" onClick={skip}><SkipForward size={14} /> Skip</Button>
        <Button size="sm" onClick={add} disabled={!acc || !(n > 0)}><Check size={14} /> Add</Button>
      </div>
    </div>
  )
}
