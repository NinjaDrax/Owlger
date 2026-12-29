import { lazy, Suspense, useEffect } from 'react'
import { LedgerProvider, UiProvider, useLedger, useUi } from './store/ledgerStore'
import { useRoute } from './router'
import { Layout } from './components/Layout'
import { Dashboard } from './pages/Dashboard'
import { Accounts } from './pages/Accounts'
import { AccountDetails } from './pages/AccountDetails'
import { Transactions } from './pages/Transactions'
import { Analytics } from './pages/Analytics'
import { Calendar } from './pages/Calendar'
import { Plan } from './pages/Plan'
import { Settings } from './pages/Settings'
import { Onboarding } from './pages/Onboarding'
import { Converter } from './pages/Converter'
import { Picks } from './pages/Picks'
import { FxProvider } from './store/fxStore'
import { Connect, Loading, LoadError } from './pages/Connect'
import { TransactionForm } from './components/TransactionForm'
import { TransactionDetail } from './components/TransactionDetail'
import { AccountForm } from './components/AccountForm'
import { PrintDialog } from './components/PrintReport'
import { Backups } from './components/Backups'
import { Toaster } from './components/Toaster'
import { UpdateBanner } from './components/UpdateBanner'
import { applyTokens, findPalette } from './theme/palettes'

// Loaded only when someone scans a bill.
const BillScanner = lazy(() => import('./components/BillScanner'))

function useTheme() {
  const { data } = useLedger()
  const { theme, palette: paletteId, customPalettes } = data.settings
  const palette = findPalette(paletteId, customPalettes)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const mode = theme === 'dark' || (theme === 'system' && mq.matches) ? 'dark' : 'light'
      applyTokens(palette[mode], mode)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [theme, palette])
}

/** Keyboard shortcut: "n" (or "+") opens a new expense from anywhere. */
function useShortcuts() {
  const { openTx, txSheet, accountSheet, print, viewTx, scanOpen } = useUi()
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable],[role="dialog"]') || e.metaKey || e.ctrlKey || e.altKey) return
      if (txSheet || accountSheet || print || viewTx || scanOpen) return
      if (e.key === 'n' || e.key === '+') { e.preventDefault(); openTx({ type: 'expense' }) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [openTx, txSheet, accountSheet, print, viewTx, scanOpen])
}

function Shell() {
  const { data, account, sync } = useLedger()
  const { scope, setScope, scanOpen } = useUi()
  const route = useRoute()
  useTheme()
  useShortcuts()

  // Drop a stale account filter (e.g. after deleting the account).
  // Only once the ledger has loaded, so a saved choice isn't dropped while accounts are still loading.
  useEffect(() => { if (sync.status === 'ready' && scope && !account(scope)) setScope('') }, [sync.status, scope, account, setScope])

  if (sync.status === 'loading') return <Loading />
  // Comic picks are public, so they open without a secret phrase.
  if (route.name === 'picks' && (sync.status === 'none' || sync.status === 'error' || !data.settings.onboarded)) {
    return (
      <main id="main" className="mx-auto min-h-dvh w-full max-w-5xl px-5 pb-16 pt-6 sm:px-8 lg:pt-10">
        <Picks guest />
      </main>
    )
  }
  if (sync.status === 'none') return <Connect />
  if (sync.status === 'error') return <LoadError />
  // Settings stays reachable before onboarding, so a backup can be restored first.
  if (!data.settings.onboarded && route.name !== 'settings') return <><Onboarding /><Toaster /></>

  let page
  switch (route.name) {
    case 'accounts': page = <Accounts />; break
    case 'account': page = <AccountDetails id={route.id} />; break
    case 'activity': page = <Transactions />; break
    case 'analytics': page = <Analytics />; break
    case 'calendar': page = <Calendar />; break
    case 'plan': page = <Plan />; break
    case 'settings': page = <><Settings /><Backups /></>; break
    case 'convert': page = <Converter />; break
    case 'picks': page = <Picks />; break
    default: page = <Dashboard />
  }

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-ink">Skip to content</a>
      <Layout route={route}>
        <div key={route.name + ('id' in route ? route.id : '')} className="anim-rise">{page}</div>
      </Layout>
      <TransactionForm />
      <TransactionDetail />
      <AccountForm />
      {scanOpen && <Suspense fallback={null}><BillScanner /></Suspense>}
      <PrintDialog />
      <Toaster />
    </>
  )
}

export default function App() {
  return (
    <LedgerProvider>
      <FxProvider>
      <UiProvider>
        <Shell />
        <UpdateBanner />
      </UiProvider>
      </FxProvider>
    </LedgerProvider>
  )
}
