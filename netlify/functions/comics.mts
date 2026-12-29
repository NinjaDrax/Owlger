import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { MongoClient, type Collection } from 'mongodb'

/**
 * Comic picks API. Anyone can read. Only the holder of LEDGER_SECRET can change picks.
 * Uses the same Netlify environment variables as ledger.mts.
 */
export const config = { path: ['/api/comics', '/api/comics/image/:id/:version'] }

const MAX_IMAGE = 100 * 1024

interface ComicDoc {
  _id: string
  title: string
  category: string
  genres: string
  status: string
  about: string
  link: string
  image: string
  createdAt: string
  updatedAt: string
}

/** An error whose message is safe to show in the app. */
class UserError extends Error {
  status: number
  constructor(message: string, status = 400) { super(message); this.status = status }
}

let ready: Promise<MongoClient> | undefined

async function comics(): Promise<Collection<ComicDoc>> {
  const uri = process.env.MONGODB_URI
  if (!uri) throw new UserError('MONGODB_URI is not set in Netlify.', 500)
  ready ??= new MongoClient(uri, { maxPoolSize: 5, serverSelectionTimeoutMS: 7000 }).connect()
  try {
    const client = await ready
    return client.db(process.env.MONGODB_DB || 'kenledger').collection<ComicDoc>('comics')
  } catch (e) { ready = undefined; throw e }
}

const hash = (s: string) => createHash('sha256').update(s).digest()

function requireAdmin(req: Request) {
  const secret = process.env.LEDGER_SECRET ?? ''
  if (secret.length < 12) throw new UserError('LEDGER_SECRET is not set in Netlify.', 500)
  let given = ''
  try { given = decodeURIComponent((req.headers.get('authorization') ?? '').replace(/^Bearer /, '')) } catch { /* treated as wrong */ }
  if (!timingSafeEqual(hash(given), hash(secret))) throw new UserError('Only the admin can change picks.', 401)
}

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function cleanLink(v: unknown): string {
  const raw = text(v, 1000)
  if (!raw) return ''
  let url: URL
  try { url = new URL(raw) } catch { throw new UserError('The link must start with https://') }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new UserError('The link must start with https://')
  return url.toString()
}

/** Returns base64 JPEG data, or an empty string when no new image was sent. */
function cleanImage(v: unknown): string {
  if (!v) return ''
  const prefix = 'data:image/jpeg;base64,'
  if (typeof v !== 'string' || !v.startsWith(prefix)) throw new UserError('That image can’t be used.')
  if (v.length > MAX_IMAGE * 1.4 + prefix.length) throw new UserError('The image must be 100 KB or smaller.')
  const bytes = Buffer.from(v.slice(prefix.length), 'base64')
  if (bytes.length > MAX_IMAGE) throw new UserError('The image must be 100 KB or smaller.')
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new UserError('That image can’t be used.')
  return bytes.toString('base64')
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

async function save(req: Request) {
  let body: Record<string, unknown>
  try { body = (await req.json()) as Record<string, unknown> } catch { throw new UserError('Invalid request.') }
  if (!body || typeof body !== 'object') throw new UserError('Invalid request.')

  const fields = {
    title: text(body.title, 150),
    category: text(body.category, 40),
    genres: text(body.genres, 150),
    status: text(body.status, 30),
    about: text(body.about, 2000),
    link: cleanLink(body.link),
  }
  if (!fields.title) throw new UserError('Enter a title.')
  if (!fields.category) throw new UserError('Choose a category.')

  const image = cleanImage(body.image)
  const now = new Date().toISOString()
  const col = await comics()
  const id = text(body.id, 100)

  if (id) {
    const result = await col.updateOne({ _id: id }, { $set: { ...fields, updatedAt: now, ...(image ? { image } : {}) } })
    if (!result.matchedCount) throw new UserError('That pick no longer exists.', 404)
  } else {
    if (!image) throw new UserError('Choose a cover image.')
    await col.insertOne({ _id: randomUUID(), ...fields, image, createdAt: now, updatedAt: now })
  }
}

export default async (req: Request) => {
  try {
    const url = new URL(req.url)

    if (req.method === 'GET' && url.pathname.startsWith('/api/comics/image/')) {
      const id = url.pathname.split('/')[4] ?? ''
      const doc = await (await comics()).findOne({ _id: id }, { projection: { image: 1 } })
      if (!doc) return new Response('Not found', { status: 404 })
      return new Response(new Uint8Array(Buffer.from(doc.image, 'base64')), {
        headers: {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    if (req.method === 'GET') {
      const list = await (await comics()).find({}, { projection: { image: 0 } }).sort({ createdAt: -1 }).toArray()
      return json({ ok: true, picks: list.map(({ _id, ...rest }) => ({ id: _id, ...rest })) })
    }

    if (req.method === 'POST') {
      requireAdmin(req)
      await save(req)
      return json({ ok: true })
    }

    if (req.method === 'DELETE') {
      requireAdmin(req)
      const id = text(url.searchParams.get('id'), 100)
      if (!id) throw new UserError('Invalid ID.')
      await (await comics()).deleteOne({ _id: id })
      return json({ ok: true })
    }

    return json({ ok: false, error: 'Method not allowed.' }, 405)
  } catch (e) {
    if (e instanceof UserError) return json({ ok: false, error: e.message }, e.status)
    console.error('comics error:', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown')
    return json({ ok: false, error: 'Couldn’t reach the database. Try again in a moment.' }, 500)
  }
}
