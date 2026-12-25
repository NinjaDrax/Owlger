import { useState } from 'react'
import { DatabaseBackup, Loader2 } from 'lucide-react'
import { useLedger, useUi } from '../store/ledgerStore'
import { Button, Confirm } from './ui'
import type { BackupInfo } from '../services/db'

const LABEL: Record<string, string> = { daily: 'Daily', manual: 'Made by you', safety: 'Before a restore or import' }

/** Copies kept in the database, with restore. */
export function Backups() {
  const { sync, backupNow, restoreBackup } = useLedger()
  const { notify } = useUi()
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<BackupInfo | null>(null)
  const [all, setAll] = useState(false)
  if (sync.conn?.demo) return null
  const list = sync.meta.backups ?? []
  const shown = all ? list : list.slice(0, 5)
  const when = (b: BackupInfo) => new Date(b.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })

  async function run(job: () => Promise<void>, done: string) {
    setBusy(true)
    try { await job(); notify(done) }
    catch (e) { notify(e instanceof Error && e.message !== 'offline' ? e.message : 'You’re offline. Try again later.') }
    finally { setBusy(false) }
  }

  return (
    <section className="mt-8">
      <h2 className="eyebrow mb-2 px-1">Automatic backups</h2>
      <div className="card divide-y divide-line">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5">
          <p className="text-[13px] text-muted">One copy is made each day you open the app. The last 30 are kept.</p>
          <Button size="sm" disabled={busy} onClick={() => void run(backupNow, 'Backup made')} className="whitespace-nowrap">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <DatabaseBackup size={14} />} Back up now
          </Button>
        </div>
        {!list.length && <p className="px-4 py-3.5 text-[13px] text-muted">No backups yet.</p>}
        {shown.map((b) => (
          <div key={b.id} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold">{when(b)}</p>
              <p className="text-[12px] text-muted">{LABEL[b.kind] ?? b.kind} · {b.accounts} accounts · {b.transactions} transactions</p>
            </div>
            <Button size="sm" variant="soft" disabled={busy} onClick={() => setPicked(b)}>Restore</Button>
          </div>
        ))}
        {list.length > 5 && <button onClick={() => setAll((v) => !v)} className="w-full px-4 py-3 text-[13px] font-semibold text-primary">{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
      </div>
      <p className="mt-2 px-1 text-[12px] text-muted">These live in the same MongoDB cluster. Also use Export Backup now and then to keep a copy elsewhere.</p>
      <Confirm open={!!picked} title="Restore this backup?" danger={false} confirmLabel="Restore" onCancel={() => setPicked(null)}
        body={picked && <>Your ledger goes back to <b className="text-ink">{when(picked)}</b>. Today’s version is backed up first, so you can return to it.</>}
        onConfirm={() => { const b = picked!; setPicked(null); void run(() => restoreBackup(b.id), 'Backup restored') }} />
    </section>
  )
}
