import { useCallback, useState } from 'react'
import { Pause, Play, Plus, Repeat } from 'lucide-react'
import type { Recurring } from '../types/ledger'
import { useLedger } from '../store/ledgerStore'
import { useBaseTransactions, useFx } from '../store/fxStore'
import { PageHeader } from '../components/Layout'
import { BudgetBar } from '../components/BudgetBar'
import { DueRecurring } from '../components/DueRecurring'
import { RecurringForm } from '../components/RecurringForm'
import { Bubble, Button, Empty, Money, SectionHead } from '../components/ui'
import { budgetStatus, EVERY, recurringOf, type BudgetStatus } from '../services/planning'
import { rangeFor } from '../services/calculations'
import { currencyMeta, money, parseAmount } from '../utils/currency'
import { formatDate, monthName, today } from '../utils/dates'

export function Plan() {
  const { data, account, category, activeAccounts, saveRecord, updateSettings } = useLedger()
  const { base, curOf } = useFx()
  const { txs } = useBaseTransactions()
  const [form, setForm] = useState<{ item?: Recurring } | null>(null)
  const closeForm = useCallback(() => setForm(null), [])

  const month = rangeFor('month', today(), data.settings.weekStart)
  const rows = budgetStatus(txs, data.categories, data.settings.budgets, month)
  const set = rows.filter((r) => r.limit > 0)
  const limit = set.reduce((s, r) => s + r.limit, 0)
  const spent = set.reduce((s, r) => s + r.spent, 0)
  const recurring = recurringOf(data.records)

  const setLimit = (id: string, value: number) => {
    const budgets = { ...data.settings.budgets }
    if (value > 0) budgets[id] = value
    else delete budgets[id]
    updateSettings({ budgets })
  }

  return (
    <>
      <PageHeader title="Plan" eyebrow="Budgets and recurring" />
      <DueRecurring />

      <SectionHead title={`${monthName(today())} budgets`} />
      {set.length > 0 && (
        <section className="card mb-3 p-5">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <p className="text-[14px] text-muted">{spent > limit ? 'Over budget by' : 'Left to spend'}</p>
            <Money value={Math.abs(limit - spent)} currency={base} className={`text-[24px] font-semibold ${spent > limit ? 'text-neg' : ''}`} fracClass="text-[.6em] text-muted" />
          </div>
          <BudgetBar pct={(spent / limit) * 100} />
          <p className="tnum mt-2 text-[12px] text-muted">{money(spent, base)} of {money(limit, base)}</p>
        </section>
      )}
      <div className="card divide-y divide-line">
        {rows.map((r) => <BudgetRow key={`${r.category.id}-${r.limit}`} row={r} currency={base} onSave={(v) => setLimit(r.category.id, v)} />)}
      </div>
      <p className="mt-2 px-1 text-[12px] text-muted">Limits are per month in {base}. Leave one empty for no limit.</p>

      <SectionHead title={`Recurring · ${recurring.length}`} action={recurring.length ? <Button size="sm" onClick={() => setForm({})}><Plus size={14} /> Add</Button> : undefined} />
      {recurring.length ? (
        <div className="card divide-y divide-line">
          {recurring.map((r) => {
            const cat = category(r.categoryId)
            const acc = account(r.accountId)
            return (
              <div key={r.id} className={`flex items-center gap-3 px-4 py-3 ${r.paused ? 'opacity-55' : ''}`}>
                <button onClick={() => setForm({ item: r })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  <Bubble size={38} color={cat?.color}>{cat?.icon ?? '🔁'}</Bubble>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{r.description}</span>
                    <span className={`block truncate text-[12px] ${acc ? 'text-muted' : 'text-neg'}`}>
                      {acc ? `${EVERY.find((e) => e.value === r.every)?.label} · ${r.paused ? 'Paused' : `Next ${formatDate(r.nextDate)}`} · ${acc.name}` : 'Its account was deleted. Tap to choose another.'}
                    </span>
                  </span>
                  <span className={`tnum text-[15px] font-semibold ${r.type === 'income' ? 'text-pos' : ''}`}>{money(r.type === 'income' ? r.amount : -r.amount, curOf(r.accountId), { sign: true })}</span>
                </button>
                <button onClick={() => saveRecord({ ...r, paused: r.paused ? undefined : true })} aria-label={r.paused ? `Resume ${r.description}` : `Pause ${r.description}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-card-2">{r.paused ? <Play size={15} /> : <Pause size={15} />}</button>
              </div>
            )
          })}
        </div>
      ) : (
        <Empty icon={<Repeat />} title="Nothing recurring yet" body="Add rent, salary or subscriptions. You confirm each one when it’s due."
          action={<Button disabled={!activeAccounts.length} onClick={() => setForm({})}><Plus size={16} /> Add recurring</Button>} />
      )}

      {form && <RecurringForm item={form.item} onClose={closeForm} />}
    </>
  )
}

function BudgetRow({ row, currency, onSave }: { row: BudgetStatus; currency: string; onSave: (v: number) => void }) {
  const { category: c, limit, spent, pct } = row
  const [value, setValue] = useState(limit ? String(limit) : '')
  const commit = () => { const v = parseAmount(value) || 0; if (v !== limit) onSave(v) }
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        <Bubble size={36} color={c.color}>{c.icon}</Bubble>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{c.name}</p>
          <p className={`tnum text-[12px] ${pct > 100 ? 'text-neg' : 'text-muted'}`}>{money(spent, currency)} spent{limit > 0 ? ` · ${Math.round(pct)}%` : ''}</p>
        </div>
        <label className="flex w-32 items-center gap-1 rounded-xl bg-card-2 px-3">
          <span className="text-[13px] text-muted">{currencyMeta(currency).symbol}</span>
          <input aria-label={`${c.name} monthly limit`} inputMode="decimal" placeholder="No limit" value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^0-9.,]/g, ''))} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
            className="tnum h-9 w-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-faint" />
        </label>
      </div>
      {limit > 0 && <div className="mt-3"><BudgetBar pct={pct} /></div>}
    </div>
  )
}
