import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { Recurring } from '../types/ledger'
import { useLedger, useUi } from '../store/ledgerStore'
import { useFx } from '../store/fxStore'
import { Button, Segmented, Sheet } from './ui'
import { EVERY } from '../services/planning'
import { parseAmount } from '../utils/currency'
import { fromISODate, today } from '../utils/dates'
import { uid } from '../utils/id'

/** Add or edit a recurring item. onClose must be stable, or the sheet steals focus. */
export function RecurringForm({ item, onClose }: { item?: Recurring; onClose: () => void }) {
  const { data, activeAccounts, saveRecord, deleteRecord } = useLedger()
  const { notify } = useUi()
  const { curOf } = useFx()
  const [type, setType] = useState<Recurring['type']>(item?.type ?? 'expense')
  const [description, setDescription] = useState(item?.description ?? '')
  const [amount, setAmount] = useState(item ? String(item.amount) : '')
  const [accountId, setAccountId] = useState(() => {
    const usable = (id?: string) => activeAccounts.find((a) => a.id === id)?.id
    return usable(item?.accountId) ?? usable(data.settings.defaultAccountId) ?? activeAccounts[0]?.id ?? ''
  })
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? '')
  const [every, setEvery] = useState<Recurring['every']>(item?.every ?? 'month')
  const [nextDate, setNextDate] = useState(item?.nextDate ?? today())
  const [error, setError] = useState('')
  const cats = data.categories.filter((c) => c.type === type)
  const roots = cats.filter((c) => !c.parentId)

  function save() {
    const n = parseAmount(amount)
    if (!description.trim()) { setError('Give it a name.'); return }
    if (!(n > 0)) { setError('Enter an amount greater than zero.'); return }
    if (!accountId) { setError('Choose an account.'); return }
    saveRecord({
      id: item?.id ?? uid(), kind: 'recurring', createdAt: item?.createdAt ?? new Date().toISOString(),
      type, description: description.trim(), amount: n, accountId, categoryId: categoryId || undefined, every, nextDate,
      // Keep the original day unless the date was changed here.
      day: item && item.nextDate === nextDate ? item.day : fromISODate(nextDate).getDate(),
      paused: item?.paused,
    })
    notify(item ? 'Changes saved' : `${description.trim()} added`)
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={item ? 'Edit recurring' : 'Add recurring'}
      footer={
        <div className="flex gap-3">
          {item && <Button variant="soft" onClick={() => { deleteRecord(item.id); notify(`${item.description} removed`, { label: 'Undo', run: () => saveRecord(item) }); onClose() }}><Trash2 size={16} /> Delete</Button>}
          <Button className="flex-1" onClick={save}>Save</Button>
        </div>
      }>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save() }}>
        <Segmented<Recurring['type']> label="Type" value={type} onChange={(t) => { setType(t); setCategoryId('') }}
          options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
        <div className="card space-y-4 p-5">
          <label className="block"><span className="eyebrow">Name</span>
            <input data-autofocus className="field" placeholder={type === 'income' ? 'e.g. Salary' : 'e.g. Rent'} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={80} />
          </label>
          <label className="block"><span className="eyebrow">Amount · {curOf(accountId)}</span>
            <input inputMode="decimal" className="field tnum" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ''))} />
          </label>
        </div>
        <div className="card grid grid-cols-2 gap-3 p-4">
          <label><span className="eyebrow mb-1 block">Repeats</span>
            <select className="select w-full" value={every} onChange={(e) => setEvery(e.target.value as Recurring['every'])}>
              {EVERY.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label><span className="eyebrow mb-1 block">Next date</span>
            <input type="date" className="select w-full !bg-none !pr-3" value={nextDate} onChange={(e) => e.target.value && setNextDate(e.target.value)} />
          </label>
          <label><span className="eyebrow mb-1 block">Account</span>
            <select className="select w-full" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label><span className="eyebrow mb-1 block">Category</span>
            <select className="select w-full" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Uncategorized</option>
              {roots.map((r) => [
                <option key={r.id} value={r.id}>{r.icon} {r.name}</option>,
                ...cats.filter((c) => c.parentId === r.id).map((c) => <option key={c.id} value={c.id}>{'\u00A0\u00A0'}{c.icon} {c.name}</option>),
              ])}
            </select>
          </label>
        </div>
        {error && <p role="alert" className="rounded-2xl bg-neg-soft px-4 py-2.5 text-sm font-medium text-neg">{error}</p>}
        <button type="submit" className="sr-only">Save</button>
      </form>
    </Sheet>
  )
}
