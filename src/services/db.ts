import type { Account, Category, LedgerData, Rec, Settings, Transaction } from '../types/ledger'
import { defaultCategories } from '../utils/constants'
import { emptyLedger, normalize } from './storage'

/** Only the secret phrase is kept in the browser, never ledger data. */
export interface Connection { token: string; demo?: false }
export interface DemoConnection { demo: true }
export type Conn = Connection | DemoConnection

const ENDPOINT = '/api/ledger'
const CONN_KEY = 'kenledger:db'
const OLD_SHEET_KEY = 'kenledger:sheet'

export function loadConnection(): Connection | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONN_KEY) ?? 'null')
    return c?.token ? { token: c.token } : null
  } catch { return null }
}
export function saveConnection(c: Connection | null) {
  try {
    if (c) localStorage.setItem(CONN_KEY, JSON.stringify({ token: c.token }))
    else localStorage.removeItem(CONN_KEY)
  } catch { /* noop */ }
}

/* ---------------- Operations sent to the database ---------------- */

export type Op =
  | { op: 'upsertAccount'; data: Account }
  | { op: 'deleteAccount'; id: string }
  | { op: 'restoreAccount'; id: string }
  | { op: 'upsertTx'; data: Transaction }
  | { op: 'deleteTx'; id: string }
  | { op: 'upsertCategory'; data: Category }
  | { op: 'deleteCategory'; id: string }
  | { op: 'upsertRecord'; data: Rec }
  | { op: 'deleteRecord'; id: string }
  | { op: 'settings'; data: Partial<Settings> }
  | { op: 'backupNow' }
  | { op: 'restoreBackup'; id: string }
  | { op: 'replaceAll'; data: { accounts: Account[]; transactions: Transaction[]; categories: Category[]; records: Rec[]; settings: Settings } }

export interface DeletedAccount { id: string; name: string; icon: string; deletedAt: string; count: number }
export interface BackupInfo { id: string; kind: string; createdAt: string; accounts: number; transactions: number }
export interface RemoteMeta {
  database?: string
  deletedAccounts?: DeletedAccount[]
  backups?: BackupInfo[]
}

export class LedgerError extends Error {}

async function parse(res: Response) {
  const text = await res.text()
  let json: { ok?: boolean; error?: string } & Record<string, unknown>
  try { json = JSON.parse(text) } catch {
    throw new LedgerError('The database service isn’t answering. Check that the Netlify function deployed. On your computer, start the app with “npx netlify dev”.')
  }
  if (!json.ok) throw new LedgerError(json.error || 'The database refused the request.')
  return json
}

// Encoded because headers can't carry characters outside Latin-1.
const auth = (c: Connection) => ({ Authorization: `Bearer ${encodeURIComponent(c.token)}` })

export async function fetchLedger(c: Connection): Promise<{ data: LedgerData; meta: RemoteMeta; empty: boolean }> {
  let res: Response
  try { res = await fetch(ENDPOINT, { headers: auth(c), cache: 'no-store' }) }
  catch { throw new LedgerError('Couldn’t reach the database. Check your internet connection.') }
  const j = await parse(res) as unknown as {
    accounts: Account[]; transactions: Transaction[]; categories: Category[]; records?: Rec[]; settings: Partial<Settings>
  } & RemoteMeta
  const base = emptyLedger()
  return {
    empty: !j.accounts.length && !j.transactions.length && !Object.keys(j.settings).length,
    meta: { database: j.database, deletedAccounts: j.deletedAccounts ?? [], backups: j.backups ?? [] },
    data: {
      version: 1,
      accounts: j.accounts.map((a) => ({ ...a, startingBalance: Number(a.startingBalance) || 0 })),
      transactions: j.transactions.map((t) => ({ ...t, description: t.description ?? '', createdAt: t.createdAt ?? '', amount: Math.abs(Number(t.amount)) || 0 })),
      categories: [...defaultCategories(), ...j.categories.map((x) => ({ ...x, custom: true }))],
      records: j.records ?? [],
      settings: { ...base.settings, ...j.settings },
    },
  }
}

export async function sendOps(c: Connection, ops: Op[]) {
  let res: Response
  try {
    res = await fetch(ENDPOINT, { method: 'POST', headers: { ...auth(c), 'Content-Type': 'application/json' }, body: JSON.stringify({ ops }) })
  } catch { throw new LedgerError('offline') }
  await parse(res)
}

export function replaceAllOp(d: LedgerData): Op {
  return { op: 'replaceAll', data: { accounts: d.accounts, transactions: d.transactions, categories: d.categories.filter((c) => c.custom), records: d.records, settings: d.settings } }
}

/** Merge queued ops: consecutive settings patches become one. */
export function coalesce(ops: Op[]): Op[] {
  const out: Op[] = []
  for (const o of ops) {
    const last = out[out.length - 1]
    if (o.op === 'settings' && last?.op === 'settings') out[out.length - 1] = { op: 'settings', data: { ...last.data, ...o.data } }
    else if (o.op === 'replaceAll') { out.length = 0; out.push(o) }
    else out.push(o)
  }
  return out
}

/**
 * Does this transaction go when the account is deleted? Transfers stay while the
 * other account still exists, so its balance doesn't change. Matches the server.
 */
export function goesWithAccount(t: Transaction, id: string, accounts: Account[]): boolean {
  if (t.accountId !== id && t.toAccountId !== id) return false
  if (t.type !== 'transfer') return true
  const other = t.accountId === id ? t.toAccountId : t.accountId
  return !accounts.some((a) => a.id !== id && a.id === other)
}

/* ---------------- One-time move from the old Google Sheet ---------------- */

export function oldSheet(): { url: string; token: string } {
  try {
    const c = JSON.parse(localStorage.getItem(OLD_SHEET_KEY) ?? 'null')
    return { url: c?.url ?? '', token: c?.token ?? '' }
  } catch { return { url: '', token: '' } }
}

/** Reads the old Sheet through its existing Apps Script. Never writes to it. */
export async function readOldSheet(url: string, token: string): Promise<LedgerData> {
  let u: URL
  try { u = new URL(url.trim()) } catch { throw new LedgerError('Paste the full Web app URL, ending in /exec.') }
  if (u.protocol !== 'https:' || !/^script\.google(usercontent)?\.com$/.test(u.hostname)) throw new LedgerError('That isn’t a Google Apps Script URL.')
  u.searchParams.set('token', token.trim())
  u.searchParams.set('t', String(Date.now()))
  let text: string
  try { text = await (await fetch(u.toString(), { redirect: 'follow' })).text() }
  catch { throw new LedgerError('Couldn’t reach Google. Check your connection.') }
  let j: { ok?: boolean; error?: string; categories?: Category[] }
  try { j = JSON.parse(text) } catch { throw new LedgerError('That link didn’t return ledger data.') }
  if (!j.ok) throw new LedgerError(j.error || 'The sheet refused the request.')
  return normalize({ ...j, categories: (j.categories ?? []).map((c) => ({ ...c, custom: true })) })
}
