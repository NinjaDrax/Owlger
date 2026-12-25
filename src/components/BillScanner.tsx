import { useEffect, useRef, useState } from 'react'
import { Camera, FileUp, Loader2, Plus, X } from 'lucide-react'
import { useLedger, useUi } from '../store/ledgerStore'
import { useFx } from '../store/fxStore'
import { Button, Sheet } from './ui'
import { disposeOcr, scanFile } from '../services/ocr'
import { addsUp, parseBill } from '../services/billParser'
import { money, parseAmount } from '../utils/currency'
import { today } from '../utils/dates'
import { uid } from '../utils/id'

interface DraftItem { id: string; name: string; qty: string; price: string; amount: string; unsure: boolean }

const n = (s: string) => parseAmount(s) || 0
/** Quantities keep three decimals, e.g. 0.455 kg. */
const q = (s: string) => Math.round((Number(s.replace(/[^0-9.]/g, '')) || 0) * 1000) / 1000
const fix = (v: number) => String(Math.round(v * 100) / 100)
const digits = (s: string) => s.replace(/[^0-9.,]/g, '')
const blank = (): DraftItem => ({ id: uid(), name: '', qty: '1', price: '', amount: '', unsure: false })

export default function BillScanner() {
  const { closeScan, notify, scope } = useUi()
  const { data, activeAccounts, addTransaction } = useLedger()
  const { curOf } = useFx()
  const [step, setStep] = useState<'pick' | 'working' | 'review'>('pick')
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [previews, setPreviews] = useState<string[]>([])
  const [shop, setShop] = useState('')
  const [date, setDate] = useState(today())
  const [items, setItems] = useState<DraftItem[]>([])
  const [tax, setTax] = useState('')
  const [discount, setDiscount] = useState('')
  const [total, setTotal] = useState('')
  const [totalFound, setTotalFound] = useState(true)
  const [accountId, setAccountId] = useState(() => {
    const usable = (id?: string) => activeAccounts.find((a) => a.id === id)?.id
    return usable(scope) ?? usable(data.settings.defaultAccountId) ?? activeAccounts[0]?.id ?? ''
  })
  const [categoryId, setCategoryId] = useState('')
  const [accepted, setAccepted] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    return () => { open.current = false; disposeOcr() }
  }, [])

  async function read(file?: File) {
    if (!file) return
    setStep('working'); setError('')
    try {
      const scan = await scanFile(file, setProgress)
      if (!open.current) return
      const bill = parseBill(scan.lines)
      setPreviews(scan.previews)
      setShop(bill.shop)
      setDate(bill.date ?? today())
      setItems(bill.items.length
        ? bill.items.map((i) => ({ id: uid(), name: i.name, qty: String(i.qty), price: fix(i.price), amount: fix(i.amount), unsure: i.unsure }))
        : [blank()])
      setTax(bill.tax ? fix(bill.tax) : '')
      setDiscount(bill.discount ? fix(bill.discount) : '')
      setTotal(bill.total ? fix(bill.total) : '')
      setTotalFound(bill.totalFound)
      if (!bill.items.length) setError('No items could be read. Add them below, or try a sharper photo.')
      setStep('review')
    } catch (e) {
      if (!open.current) return
      setError(e instanceof Error ? e.message : 'Couldn’t read that file.')
      setStep('pick')
    }
  }

  const change = (id: string, patch: Partial<DraftItem>) => {
    setAccepted(false)
    setItems((list) => list.map((i) => {
      if (i.id !== id) return i
      const next = { ...i, ...patch, unsure: false }
      if (patch.qty != null || patch.price != null) next.amount = fix(q(next.qty) * n(next.price))
      else if (patch.amount != null && q(next.qty) > 0) next.price = fix(n(next.amount) / q(next.qty))
      return next
    }))
  }

  const cur = curOf(accountId)
  const sum = Math.round(items.reduce((s, i) => s + n(i.amount), 0) * 100) / 100
  const matches = addsUp(sum, n(tax), n(discount), n(total))
  const unsure = items.filter((i) => i.unsure).length

  function save() {
    if (!accountId) { setError('Choose an account.'); return }
    if (n(total) <= 0) { setError('Enter the bill total.'); return }
    if (!matches && !accepted) { setError('The items don’t add up to the total. Correct them, or tick the box to save anyway.'); return }
    const name = shop.trim() || 'Bill'
    addTransaction({
      type: 'expense', amount: n(total), accountId, date, description: name.slice(0, 80), categoryId: categoryId || undefined,
      bill: {
        shop: name, tax: n(tax), discount: n(discount), total: n(total), currency: cur,
        items: items.filter((i) => i.name.trim() || n(i.amount) > 0).map((i) => ({ name: i.name.trim() || 'Item', qty: q(i.qty) || 1, price: n(i.price), amount: n(i.amount) })),
      },
    })
    notify(`Bill saved · ${money(n(total), cur)}`)
    closeScan()
  }

  if (!activeAccounts.length) {
    return <Sheet open onClose={closeScan} title="Add an account first"><p className="py-2 text-sm text-muted">Kenledger needs at least one account to record a bill against.</p></Sheet>
  }

  const roots = data.categories.filter((c) => c.type === 'expense' && !c.parentId)

  return (
    <Sheet open wide onClose={closeScan} title={step === 'review' ? 'Check the bill' : 'Scan a bill'}
      footer={step === 'review' ? <Button size="lg" className="w-full" onClick={save}>Save as Expense</Button> : undefined}>

      {step === 'pick' && (
        <div className="space-y-3">
          <p className="text-[14px] text-muted">Take a clear, flat photo in good light, or choose an image or PDF. The bill is read on this device.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Button size="lg" onClick={() => cameraRef.current?.click()}><Camera size={18} /> Take photo</Button>
            <Button size="lg" variant="soft" onClick={() => fileRef.current?.click()}><FileUp size={18} /> Choose file</Button>
          </div>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
          <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" className="hidden" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} />
          <p className="text-[12px] text-muted">The first photo downloads the reading models, so use Wi-Fi. They are then kept for offline use.</p>
        </div>
      )}

      {step === 'working' && (
        <div role="status" className="flex flex-col items-center gap-4 py-16 text-center text-sm text-muted">
          <Loader2 size={28} className="animate-spin text-primary" />{progress}
        </div>
      )}

      {step === 'review' && (
        <div className="grid gap-4 sm:grid-cols-[.8fr_1.2fr]">
          <div>
            <div className="max-h-56 overflow-auto rounded-2xl bg-card-2 sm:sticky sm:top-0 sm:max-h-[65dvh]">
              {previews.map((src, i) => <a key={i} href={src} download={`bill-page-${i + 1}.jpg`} title="Download image"><img src={src} alt={`Bill page ${i + 1}`} className="w-full" /></a>)}
            </div>
            <p className="mt-2 text-[12px] text-muted">The image isn’t stored. Tap it to download a copy.</p>
          </div>

          <div className="min-w-0 space-y-3">
            {unsure > 0 && <p className="rounded-2xl bg-neg-soft px-4 py-2.5 text-[13px] text-neg">Check the {unsure} outlined {unsure === 1 ? 'item' : 'items'}. The reading was uncertain.</p>}
            <div className="card grid grid-cols-2 gap-3 p-4">
              <label className="col-span-2"><span className="eyebrow">Shop</span><input className="field" value={shop} onChange={(e) => setShop(e.target.value)} maxLength={80} /></label>
              <label><span className="eyebrow mb-1 block">Date</span><input type="date" className="select w-full !bg-none !pr-3" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
              <label><span className="eyebrow mb-1 block">Account</span>
                <select className="select w-full" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
              <label className="col-span-2"><span className="eyebrow mb-1 block">Category</span>
                <select className="select w-full" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Uncategorized</option>
                  {roots.map((r) => (
                    <optgroup key={r.id} label={r.name}>
                      <option value={r.id}>{r.icon} {r.name}</option>
                      {data.categories.filter((c) => c.parentId === r.id).map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2">
              {items.map((i, at) => (
                <div key={i.id} className={`card p-3 ${i.unsure ? 'ring-1 ring-neg' : ''}`}>
                  <div className="flex items-center gap-2">
                    <input aria-label={`Item ${at + 1} name`} placeholder="Item" className="field !py-1.5" value={i.name} onChange={(e) => change(i.id, { name: e.target.value })} maxLength={100} />
                    <button type="button" aria-label={`Remove item ${at + 1}`} onClick={() => { setAccepted(false); setItems((l) => l.filter((x) => x.id !== i.id)) }} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-card-2"><X size={15} /></button>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <NumberBox label="Qty" value={i.qty} onChange={(v) => change(i.id, { qty: v })} />
                    <NumberBox label="Price" value={i.price} onChange={(v) => change(i.id, { price: v })} />
                    <NumberBox label="Amount" value={i.amount} onChange={(v) => change(i.id, { amount: v })} />
                  </div>
                </div>
              ))}
              <Button size="sm" variant="soft" onClick={() => setItems((l) => [...l, blank()])}><Plus size={14} /> Add item</Button>
            </div>

            <div className="card grid grid-cols-3 gap-2 p-4">
              <NumberBox label="Tax" value={tax} onChange={(v) => { setTax(v); setAccepted(false) }} />
              <NumberBox label="Discount" value={discount} onChange={(v) => { setDiscount(v); setAccepted(false) }} />
              <NumberBox label={`Total ${cur}`} value={total} onChange={(v) => { setTotal(v); setTotalFound(true); setAccepted(false) }} />
              <p className="col-span-3 text-[13px] text-muted">Items add up to {money(sum, cur)}.</p>
              {!totalFound && <p className="col-span-3 text-[13px] text-neg">No total was found on the bill, so this is the sum of the items.</p>}
              {!matches && (
                <div className="col-span-3 rounded-2xl bg-neg-soft p-3 text-[13px] text-neg">
                  <p className="font-semibold">The items don’t match the total.</p>
                  <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /> I’ve checked it. Save anyway.</label>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {error && <p role="alert" className="mt-3 rounded-2xl bg-neg-soft px-4 py-2.5 text-sm font-medium text-neg">{error}</p>}
    </Sheet>
  )
}

function NumberBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="min-w-0"><span className="eyebrow mb-1 block truncate">{label}</span>
      <input inputMode="decimal" className="select tnum w-full !bg-none !pr-3" value={value} onChange={(e) => onChange(digits(e.target.value))} />
    </label>
  )
}
