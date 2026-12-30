import { ArrowRightLeft, Plus, Wallet } from 'lucide-react'
import { useFx } from '../store/fxStore'
import { useLedger, useUi } from '../store/ledgerStore'
import { PageHeader } from '../components/Layout'
import { AccountCard } from '../components/AccountCard'
import { Button, Empty, Money, SectionHead } from '../components/ui'
import { money } from '../utils/currency'

export function Accounts() {
  const { data, activeAccounts, balances } = useLedger()
  const { openAccount } = useUi()
  const { base: cur, toBase, totalBase: total, mixed, openConverter } = useFx()
  const archived = data.accounts.filter((a) => a.archived)
  const own = activeAccounts.filter((a) => a.type !== 'person')
  const people = activeAccounts.filter((a) => a.type === 'person')
  const peopleBase = people.map((a) => toBase(balances[a.id] ?? 0, a.currency || cur) ?? 0)
  const owedToYou = peopleBase.reduce((s, v) => s + Math.max(v, 0), 0)
  const youOwe = peopleBase.reduce((s, v) => s + Math.max(-v, 0), 0)
  // Everything in the main currency at today's rate.
  const inBase = activeAccounts.map((a) => toBase(balances[a.id] ?? 0, a.currency || cur) ?? 0)
  const assets = inBase.filter((v) => v >= 0).reduce((s, v) => s + v, 0)
  const owed = inBase.filter((v) => v < 0).reduce((s, v) => s + v, 0)

  return (
    <>
      <PageHeader title="Accounts" eyebrow={`${own.length} ${own.length === 1 ? 'account' : 'accounts'}`}
        right={<>
          <Button size="sm" variant="soft" onClick={() => openConverter()} className="whitespace-nowrap"><ArrowRightLeft size={15} /> Convert</Button>
          <Button size="sm" onClick={() => openAccount()} className="whitespace-nowrap"><Plus size={16} /> Account</Button>
        </>} />

      {activeAccounts.length > 0 && (
        <section className="card mb-5 grid grid-cols-3 divide-x divide-line p-5 text-center">
          <div><p className="eyebrow">Net worth{mixed ? ' ≈' : ''}</p><Money value={total} currency={cur} className="mt-1 block text-[18px] font-semibold sm:text-[22px]" fracClass="text-[.6em] text-muted" /></div>
          <div><p className="eyebrow">Have</p><Money value={assets} currency={cur} className="mt-1 block text-[18px] font-semibold text-pos sm:text-[22px]" fracClass="text-[.6em] opacity-60" /></div>
          <div><p className="eyebrow">Owe</p><Money value={owed} currency={cur} className="mt-1 block text-[18px] font-semibold text-neg sm:text-[22px]" fracClass="text-[.6em] opacity-60" /></div>
        </section>
      )}

      {mixed && activeAccounts.length > 0 && (
        <p className="-mt-2 mb-5 px-1 text-[12px] text-muted">Totals are in {cur}, converting other currencies at today’s rate.</p>
      )}

      {activeAccounts.length ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {own.map((a) => <AccountCard key={a.id} account={a} />)}
          <button onClick={() => openAccount()} className="flex min-h-[88px] items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-line text-sm font-semibold text-muted hover:border-primary hover:text-primary">
            <Plus size={18} /> Add Account
          </button>
        </div>
      ) : (
        <Empty icon={<Wallet />} title="Create your first account" body="Add a bank account, cash wallet, or anything else you use."
          action={<Button onClick={() => openAccount()}><Plus size={16} /> Add Account</Button>} />
      )}

      {people.length > 0 && (
        <>
          <SectionHead title={`People · ${people.length}`} />
          <p className="-mt-1 mb-3 px-1 text-[12px] text-muted">Owed to you: {money(owedToYou, cur)} · You owe: {money(youOwe, cur)}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {people.map((a) => <AccountCard key={a.id} account={a} />)}
          </div>
        </>
      )}

      {archived.length > 0 && (
        <>
          <SectionHead title={`Archived · ${archived.length}`} />
          <p className="-mt-1 mb-3 px-1 text-[12px] text-muted">Not counted in your totals. Open one to bring it back.</p>
          <div className="grid gap-3 opacity-70 sm:grid-cols-2">
            {archived.map((a) => <AccountCard key={a.id} account={a} />)}
          </div>
        </>
      )}
    </>
  )
}
