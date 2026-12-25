import { createHash, timingSafeEqual } from 'node:crypto'
import { MongoClient, type AnyBulkWriteOperation, type Db } from 'mongodb'

/**
 * Kenledger database API.
 * Environment variables (set in Netlify, never in code):
 *   MONGODB_URI    Atlas connection string
 *   LEDGER_SECRET  the phrase you type into Kenledger (12+ characters)
 *   MONGODB_DB     optional database name, default "kenledger"
 */
export const config = { path: '/api/ledger' }

interface Doc { _id: string; [key: string]: unknown }
type Raw = Record<string, unknown>
type Name = 'accounts' | 'transactions' | 'categories' | 'settings'
const NAMES: Name[] = ['accounts', 'transactions', 'categories', 'settings']

const FIELDS = {
  accounts: ['name', 'type', 'startingBalance', 'currency', 'icon', 'color', 'createdAt', 'archived'],
  transactions: ['accountId', 'toAccountId', 'type', 'amount', 'toAmount', 'categoryId', 'description', 'date', 'notes', 'createdAt'],
  categories: ['name', 'icon', 'color', 'type', 'parentId'],
}

/** An error whose message is safe to show in the app. */
class UserError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

/* ---------------- Connection (reused while the function stays warm) ---------------- */

let ready: Promise<MongoClient> | undefined

async function connect(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new UserError('MONGODB_URI is not set in Netlify.', 500)
  const client = new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 7000, ignoreUndefined: true })
  await client.connect()
  const tx = client.db(process.env.MONGODB_DB || 'kenledger').collection<Doc>('transactions')
  await tx.createIndexes([
    { key: { accountId: 1 } },
    { key: { toAccountId: 1 } },
    { key: { categoryId: 1 } },
    { key: { deletedWith: 1 }, sparse: true },
  ])
  return client
}

async function getClient() {
  ready ??= connect()
  try { return await ready } catch (e) { ready = undefined; throw e }
}

/* ---------------- Validation ---------------- */

function id(v: unknown): string {
  if (typeof v !== 'string' || !v || v.length > 200) throw new UserError('Invalid ID.')
  return v
}

/** Copies only known, plain values, so query operators can never be smuggled in. */
function pick(src: Raw, fields: string[]): Raw {
  const out: Raw = {}
  for (const f of fields) {
    const v = src[f]
    if (v == null || typeof v === 'object') continue
    out[f] = v
  }
  return out
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)

function cleanBill(v: unknown): Raw | undefined {
  if (!v || typeof v !== 'object') return undefined
  const b = v as Raw
  return {
    shop: String(b.shop ?? '').slice(0, 120),
    items: (Array.isArray(b.items) ? (b.items as Raw[]) : []).slice(0, 500).map((i) => ({
      name: String(i.name ?? '').slice(0, 200), qty: num(i.qty), price: num(i.price), amount: num(i.amount),
    })),
    tax: num(b.tax),
    discount: num(b.discount),
    total: num(b.total),
    currency: String(b.currency ?? '').slice(0, 8),
  }
}

function toDoc(name: 'accounts' | 'transactions' | 'categories', data: unknown): Doc {
  if (!data || typeof data !== 'object') throw new UserError('Invalid record.')
  const src = data as Raw
  const doc: Doc = { ...pick(src, FIELDS[name]), _id: id(src.id) }
  if (name === 'transactions') {
    const bill = cleanBill(src.bill)
    if (bill) doc.bill = bill
  }
  return doc
}

function settingKey(k: string) {
  if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(k)) throw new UserError('Invalid setting.')
  return k
}

/* ---------------- Reading ---------------- */

const LIVE = { deletedAt: { $exists: false } }
const fromDoc = ({ _id, deletedAt: _d, deletedWith: _w, ...rest }: Doc) => ({ id: _id, ...rest })

async function readAll(db: Db) {
  const [accounts, transactions, categories, settings, gone, counts] = await Promise.all([
    db.collection<Doc>('accounts').find(LIVE).sort({ createdAt: 1 }).toArray(),
    db.collection<Doc>('transactions').find(LIVE).toArray(),
    db.collection<Doc>('categories').find().toArray(),
    db.collection<Doc>('settings').find().toArray(),
    db.collection<Doc>('accounts').find({ deletedAt: { $exists: true } }).sort({ deletedAt: -1 }).toArray(),
    db.collection<Doc>('transactions').aggregate<{ _id: string; n: number }>([
      { $match: { deletedWith: { $exists: true } } },
      { $group: { _id: '$deletedWith', n: { $sum: 1 } } },
    ]).toArray(),
  ])
  const countOf = new Map(counts.map((c) => [c._id, c.n]))
  return {
    ok: true,
    database: db.databaseName,
    accounts: accounts.map(fromDoc),
    transactions: transactions.map(fromDoc),
    categories: categories.map(fromDoc),
    settings: Object.fromEntries(settings.map((s) => [s._id, s.value])),
    deletedAccounts: gone.map((a) => ({
      id: a._id, name: String(a.name ?? ''), icon: String(a.icon ?? ''), deletedAt: String(a.deletedAt), count: countOf.get(a._id) ?? 0,
    })),
  }
}

/* ---------------- Writing ---------------- */

async function applyOps(client: MongoClient, db: Db, ops: Raw[]) {
  const col = (n: Name) => db.collection<Doc>(n)
  const queued: Record<Name, AnyBulkWriteOperation<Doc>[]> = { accounts: [], transactions: [], categories: [], settings: [] }

  // Simple writes are collected and sent as one request per collection.
  const flush = async () => {
    for (const n of NAMES) {
      if (!queued[n].length) continue
      await col(n).bulkWrite(queued[n], { ordered: true })
      queued[n] = []
    }
  }
  const upsert = (n: 'accounts' | 'transactions' | 'categories', data: unknown) => {
    const { _id, ...replacement } = toDoc(n, data)
    queued[n].push({ replaceOne: { filter: { _id }, replacement, upsert: true } })
  }

  for (const op of ops) {
    switch (op.op) {
      case 'upsertAccount': upsert('accounts', op.data); break
      case 'upsertTx': upsert('transactions', op.data); break
      case 'upsertCategory': upsert('categories', op.data); break
      case 'deleteTx': queued.transactions.push({ deleteOne: { filter: { _id: id(op.id) } } }); break

      case 'settings':
        for (const [k, value] of Object.entries((op.data ?? {}) as Raw)) {
          queued.settings.push({ updateOne: { filter: { _id: settingKey(k) }, update: { $set: { value } }, upsert: true } })
        }
        break

      case 'deleteCategory': {
        await flush()
        const target = id(op.id)
        const children = await col('categories').find({ parentId: target }).project<{ _id: string }>({ _id: 1 }).toArray()
        const ids = [target, ...children.map((c) => c._id)]
        await col('transactions').updateMany({ categoryId: { $in: ids } }, { $unset: { categoryId: '' } })
        await col('categories').deleteMany({ _id: { $in: ids } })
        break
      }

      // Hidden, not erased: everything is tagged so it can be restored later.
      case 'deleteAccount': {
        await flush()
        const target = id(op.id)
        const others = await col('accounts').find({ ...LIVE, _id: { $ne: target } }).project<{ _id: string }>({ _id: 1 }).toArray()
        const live = others.map((a) => a._id)
        const mark = { $set: { deletedAt: new Date().toISOString(), deletedWith: target } }
        await col('transactions').updateMany({
          ...LIVE,
          $or: [
            { accountId: target, type: { $ne: 'transfer' } },
            // A transfer stays while its other account exists, so that balance doesn't move.
            { type: 'transfer', accountId: target, toAccountId: { $nin: live } },
            { type: 'transfer', toAccountId: target, accountId: { $nin: live } },
          ],
        }, mark)
        await col('accounts').updateOne({ _id: target }, mark)
        break
      }

      case 'restoreAccount': {
        await flush()
        const target = id(op.id)
        const clear = { $unset: { deletedAt: '', deletedWith: '' } }
        await col('accounts').updateOne({ _id: target }, clear)
        await col('transactions').updateMany({ deletedWith: target }, clear)
        break
      }

      case 'replaceAll': {
        await flush()
        const d = (op.data ?? {}) as Raw
        const list = (v: unknown) => (Array.isArray(v) ? v : [])
        const next: Record<Name, Doc[]> = {
          accounts: list(d.accounts).map((x) => toDoc('accounts', x)),
          transactions: list(d.transactions).map((x) => toDoc('transactions', x)),
          categories: list(d.categories).map((x) => toDoc('categories', x)),
          settings: Object.entries((d.settings ?? {}) as Raw).map(([k, value]) => ({ _id: settingKey(k), value })),
        }
        // All or nothing: a failed import leaves the old data in place.
        const session = client.startSession()
        try {
          await session.withTransaction(async () => {
            for (const n of NAMES) {
              await col(n).deleteMany({}, { session })
              if (next[n].length) await col(n).insertMany(next[n], { session })
            }
          })
        } finally { await session.endSession() }
        break
      }

      default: throw new UserError(`Unknown operation: ${String(op.op)}`)
    }
  }
  await flush()
}

/* ---------------- Request handling ---------------- */

const hash = (s: string) => createHash('sha256').update(s).digest()

function authorize(req: Request) {
  const secret = process.env.LEDGER_SECRET ?? ''
  if (secret.length < 12) throw new UserError('Set LEDGER_SECRET in Netlify to a phrase of at least 12 characters, then redeploy.', 500)
  const given = decodeURIComponent((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''))
  if (!timingSafeEqual(hash(given), hash(secret))) throw new UserError('Wrong secret phrase.', 401)
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

export default async (req: Request) => {
  try {
    authorize(req)
    const client = await getClient()
    const db = client.db(process.env.MONGODB_DB || 'kenledger')
    if (req.method === 'GET') return json(await readAll(db))
    if (req.method === 'POST') {
      const body = (await req.json()) as { ops?: Raw[] }
      await applyOps(client, db, Array.isArray(body.ops) ? body.ops : [])
      return json({ ok: true })
    }
    return json({ ok: false, error: 'Method not allowed.' }, 405)
  } catch (e) {
    if (e instanceof UserError) return json({ ok: false, error: e.message }, e.status)
    console.error('ledger error:', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown')
    return json({ ok: false, error: 'Couldn’t reach the database. Check the Atlas password, network access and the Netlify function log.' }, 500)
  }
}
