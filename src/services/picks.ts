export interface ComicPick {
  id: string
  title: string
  category: string
  genres: string
  status: string
  about: string
  link: string
  createdAt: string
  updatedAt: string
}

export interface PickDraft {
  id?: string
  title: string
  category: string
  genres: string
  status: string
  about: string
  link: string
  /** A JPEG data URL. Left out when editing without changing the image. */
  image?: string
}

const ENDPOINT = '/api/comics'
export const MAX_IMAGE = 100 * 1024

async function call(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  let res: Response
  try { res = await fetch(url, { cache: 'no-store', ...init }) }
  catch { throw new Error('Couldn’t connect. Check your internet connection.') }
  let body: Record<string, unknown>
  try { body = (await res.json()) as Record<string, unknown> }
  catch { throw new Error('The picks service isn’t answering. Check that the Netlify function deployed.') }
  if (!body.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Something went wrong.')
  return body
}

const auth = (token: string) => ({ Authorization: `Bearer ${encodeURIComponent(token)}` })

export async function fetchPicks(): Promise<ComicPick[]> {
  const body = await call(ENDPOINT)
  return Array.isArray(body.picks) ? (body.picks as ComicPick[]) : []
}

export async function savePick(token: string, draft: PickDraft): Promise<void> {
  await call(ENDPOINT, {
    method: 'POST',
    headers: { ...auth(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(draft),
  })
}

export async function deletePick(token: string, id: string): Promise<void> {
  await call(`${ENDPOINT}?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth(token) })
}

/** The version changes after each edit, so phones never show an old cover. */
export const imageUrl = (p: ComicPick) =>
  `${ENDPOINT}/image/${encodeURIComponent(p.id)}/${Date.parse(p.updatedAt) || 0}`

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('Couldn’t read that image.'))
    reader.readAsDataURL(blob)
  })
}

/** Shrinks any photo to a JPEG of 100 KB or less. */
export async function shrinkImage(file: File): Promise<{ dataUrl: string; size: number }> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) }
  catch { throw new Error('Couldn’t open that image. Try a JPG, PNG or WebP.') }

  try {
    for (let max = 1000; max >= 200; max = Math.round(max * 0.75)) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('This browser can’t resize images.')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

      for (const quality of [0.85, 0.7, 0.55, 0.4]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (blob && blob.size <= MAX_IMAGE) return { dataUrl: await toDataUrl(blob), size: blob.size }
      }
    }
  } finally { bitmap.close() }
  throw new Error('Couldn’t shrink that image below 100 KB. Try another one.')
}
