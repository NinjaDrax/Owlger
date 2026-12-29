import { useState } from 'react'
import { Library, Link2, Loader2 } from 'lucide-react'
import { useLedger } from '../store/ledgerStore'
import { Logo } from '../components/Layout'
import { Button } from '../components/ui'
import { oldSheet } from '../services/db'

export function Connect() {
  const { connect, sync } = useLedger()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(sync.loadError ?? '')
  const [hadSheet] = useState(() => !!oldSheet().url)

  async function submit() {
    if (!token.trim()) { setError('Enter your secret phrase.'); return }
    setBusy(true); setError('')
    try {
      await connect({ token: token.trim() })
      if (hadSheet) window.location.hash = '#/settings'
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t connect.') }
    finally { setBusy(false) }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="flex items-center gap-3">
        <Logo size={44} />
        <div>
          <p className="eyebrow">Welcome to</p>
          <h1 className="text-[26px] font-semibold tracking-tight">Kenledger</h1>
        </div>
      </div>
      <p className="mt-5 text-[15px] leading-relaxed text-muted">
        Your ledger lives in <b className="text-ink">your own MongoDB database</b>. Every device you connect sees the same accounts and transactions.
      </p>
      {hadSheet && (
        <p className="mt-4 rounded-2xl bg-pos-soft px-4 py-3 text-[14px] leading-relaxed text-ink">
          This device used a Google Sheet. Your data is still there. Connect, then choose <b>Import from Google Sheet</b> in Settings.
        </p>
      )}

      <form className="card mt-6 space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <label className="block">
          <span className="eyebrow mb-1 block">Secret phrase</span>
          <input type="password" className="field" placeholder="Your LEDGER_SECRET from Netlify" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <p role="alert" className="rounded-2xl bg-neg-soft px-4 py-2.5 text-sm font-medium text-neg">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? <><Loader2 size={18} className="animate-spin" /> Connecting…</> : <><Link2 size={18} /> Connect</>}
        </Button>
      </form>

      <a href="#/picks" className="mt-4 inline-flex h-14 items-center justify-center gap-2 rounded-full bg-card-2 px-6 text-[15px] font-semibold text-ink">
        <Library size={18} /> Browse comic picks
      </a>

      <div className="mt-6 text-center">
        <button onClick={() => void connect({ demo: true })} className="text-[13px] font-semibold text-primary underline underline-offset-4">
          Just look around with demo data (nothing is saved)
        </button>
      </div>
    </div>
  )
}

export function Loading({ label = 'Opening your ledger…' }: { label?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-4 text-muted">
        <Logo size={96} />
        <p className="flex items-center gap-2 text-sm"><Loader2 size={16} className="animate-spin" /> {label}</p>
      </div>
    </div>
  )
}

export function LoadError() {
  const { sync, connect, disconnect } = useLedger()
  const [busy, setBusy] = useState(false)
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="card w-full max-w-sm p-6 text-center">
        <Logo size={48} />
        <h1 className="mt-4 text-[20px] font-semibold">Can’t open your ledger</h1>
        <p className="mt-2 text-sm text-muted">{sync.loadError}</p>
        <div className="mt-6 flex flex-col gap-2">
          <Button disabled={busy} onClick={async () => { if (!sync.conn) return; setBusy(true); try { await connect(sync.conn) } catch { /* the message above stays */ } finally { setBusy(false) } }}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null} Try again
          </Button>
          <Button variant="soft" onClick={disconnect}>Use a different phrase</Button>
        </div>
      </div>
    </div>
  )
}
