import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ExternalLink, ImagePlus, Library, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useLedger, useUi } from '../store/ledgerStore'
import { Logo, PageHeader } from '../components/Layout'
import { Button, Confirm, Empty, Sheet } from '../components/ui'
import { deletePick, fetchPicks, imageUrl, savePick, shrinkImage, type ComicPick } from '../services/picks'

const DEFAULT_CATEGORIES = ['Manga', 'Manhwa', 'Manhua', 'Comics']
const STATUSES = ['Ongoing', 'Completed', 'On hiatus']
const NEW_CATEGORY = '__new__'

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.')
const searchUrl = (p: ComicPick) =>
  `https://www.google.com/search?q=${encodeURIComponent(`${p.title} ${p.category} where to read officially`)}`

/** Public comic recommendations. Guests can browse; the connected owner can edit. */
export function Picks({ guest = false }: { guest?: boolean }) {
  const { sync } = useLedger()
  const { notify } = useUi()
  const token = !guest && sync.status === 'ready' && sync.conn && !sync.conn.demo ? sync.conn.token : ''

  const [picks, setPicks] = useState<ComicPick[] | null>(null)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [viewing, setViewing] = useState<ComicPick | null>(null)
  const [form, setForm] = useState<{ pick: ComicPick | null } | null>(null)
  const [removing, setRemoving] = useState<ComicPick | null>(null)

  const load = useCallback(async () => {
    try {
      const list = await fetchPicks()
      setPicks(list)
      setError('')
    } catch (e) { setError(message(e)) }
  }, [])

  useEffect(() => { void load() }, [load])

  const closeView = useCallback(() => setViewing(null), [])
  const closeForm = useCallback(() => setForm(null), [])
  const closeRemove = useCallback(() => setRemoving(null), [])

  const all = picks ?? []
  const used = [...new Set(all.map((p) => p.category))]
  const filters = [...DEFAULT_CATEGORIES.filter((c) => used.includes(c)), ...used.filter((c) => !DEFAULT_CATEGORIES.includes(c)).sort()]
  const choices = [...DEFAULT_CATEGORIES, ...used.filter((c) => !DEFAULT_CATEGORIES.includes(c)).sort()]
  // Falls back to "All" if the chosen category's last pick is deleted.
  const activeCategory = used.includes(category) ? category : ''
  const needle = query.trim().toLowerCase()
  const shown = all.filter((p) =>
    (!activeCategory || p.category === activeCategory) &&
    (!needle || `${p.title} ${p.genres} ${p.category}`.toLowerCase().includes(needle)))

  async function remove(p: ComicPick) {
    setRemoving(null)
    try {
      await deletePick(token, p.id)
      notify('Pick deleted')
      await load()
    } catch (e) { notify(message(e)) }
  }

  const addButton = token
    ? <Button size="sm" onClick={() => setForm({ pick: null })}><Plus size={15} /> Add pick</Button>
    : undefined

  return (
    <>
      {guest ? (
        <header className="mb-6 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Logo size={40} />
            <div className="min-w-0">
              <h1 className="text-[22px] font-semibold leading-tight tracking-tight sm:text-[28px]">Comic picks</h1>
              <p className="eyebrow mt-1">Worth reading</p>
            </div>
          </div>
          <a href="#/" className="shrink-0 text-[13px] font-semibold text-primary underline underline-offset-4">Open ledger</a>
        </header>
      ) : (
        <PageHeader title="Comic picks" eyebrow="Worth reading" right={addButton} />
      )}

      {all.length > 0 && (
        <div className="mb-5 space-y-3">
          <label className="flex items-center gap-2.5 rounded-full bg-card-2 px-4">
            <Search size={16} className="shrink-0 text-muted" />
            <span className="sr-only">Search picks</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search title or genre"
              className="h-11 w-full bg-transparent text-[16px] text-ink outline-none placeholder:text-muted" />
          </label>
          <div className="no-scrollbar flex gap-2 overflow-x-auto py-1" role="group" aria-label="Category">
            {['', ...filters].map((c) => (
              <button key={c || 'all'} onClick={() => setCategory(c)} aria-pressed={activeCategory === c}
                className={`h-9 shrink-0 rounded-full px-4 text-[13px] font-semibold transition-colors ${activeCategory === c ? 'bg-primary text-primary-ink' : 'bg-card-2 text-muted hover:text-ink'}`}>
                {c || 'All'}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-neg-soft px-4 py-3 text-sm font-medium text-neg">
          <span>{error}</span>
          <button onClick={() => void load()} className="shrink-0 underline underline-offset-4">Try again</button>
        </div>
      )}

      {!picks && !error && (
        <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" /> Loading picks…
        </p>
      )}

      {picks && !all.length && (
        <Empty icon={<Library size={24} />} title="No picks yet"
          body={token ? 'Add the first comic you want to recommend.' : 'Recommendations will show up here.'}
          action={addButton} />
      )}

      {all.length > 0 && !shown.length && <p className="py-12 text-center text-sm text-muted">Nothing matches your search.</p>}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {shown.map((p) => (
          <li key={p.id}>
            <button onClick={() => setViewing(p)} className="card block h-full w-full overflow-hidden text-left transition-transform active:scale-[.98]">
              <img src={imageUrl(p)} alt="" loading="lazy" className="aspect-[3/4] w-full bg-card-2 object-cover" />
              <span className="block p-3.5">
                <span className="line-clamp-2 text-[14px] font-semibold leading-snug">{p.title}</span>
                <span className="mt-1 block truncate text-[12px] text-muted">{[p.category, p.status].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {/* Rendered on the body so the mobile bar can't cover them. */}
      {createPortal(
        <>
          <Sheet open={!!viewing} onClose={closeView} title={viewing?.title ?? ''}
            footer={viewing && (
              <div className="flex flex-col gap-2">
                {viewing.link && (
                  <a href={viewing.link} target="_blank" rel="noopener noreferrer"
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-ink">
                    <ExternalLink size={16} /> Open link
                  </a>
                )}
                <a href={searchUrl(viewing)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-card-2 px-5 text-sm font-semibold text-ink">
                  <Search size={16} /> Find where to read
                </a>
                {token && (
                  <div className="flex gap-2">
                    <Button variant="ghost" className="flex-1" onClick={() => { setForm({ pick: viewing }); setViewing(null) }}><Pencil size={15} /> Edit</Button>
                    <Button variant="ghost" className="flex-1 text-neg" onClick={() => { setRemoving(viewing); setViewing(null) }}><Trash2 size={15} /> Delete</Button>
                  </div>
                )}
              </div>
            )}>
            {viewing && (
              <div className="py-2">
                <img src={imageUrl(viewing)} alt={`${viewing.title} cover`} className="mx-auto max-h-[42dvh] rounded-2xl object-contain" />
                <p className="mt-4 text-[13px] font-semibold text-primary">{[viewing.category, viewing.status].filter(Boolean).join(' · ')}</p>
                {viewing.genres && <p className="mt-1 text-[13px] text-muted">{viewing.genres}</p>}
                {viewing.about && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed">{viewing.about}</p>}
              </div>
            )}
          </Sheet>

          {form && token && (
            <PickForm pick={form.pick} token={token} categories={choices} onClose={closeForm}
              onSaved={() => { setForm(null); notify(form.pick ? 'Pick updated' : 'Pick added'); void load() }} />
          )}

          <Confirm open={!!removing} title="Delete this pick?" confirmLabel="Delete" onCancel={closeRemove}
            body={removing && <><b className="text-ink">{removing.title}</b> will disappear for everyone.</>}
            onConfirm={() => { if (removing) void remove(removing) }} />
        </>,
        document.body,
      )}
    </>
  )
}

function PickForm({ pick, token, categories, onClose, onSaved }: {
  pick: ComicPick | null; token: string; categories: string[]; onClose: () => void; onSaved: () => void
}) {
  const [title, setTitle] = useState(pick?.title ?? '')
  const [category, setCategory] = useState(pick?.category ?? categories[0])
  const [newCategory, setNewCategory] = useState('')
  const [genres, setGenres] = useState(pick?.genres ?? '')
  const [status, setStatus] = useState(pick?.status ?? '')
  const [about, setAbout] = useState(pick?.about ?? '')
  const [link, setLink] = useState(pick?.link ?? '')
  const [image, setImage] = useState<{ dataUrl: string; size: number } | null>(null)
  const [shrinking, setShrinking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const preview = image?.dataUrl ?? (pick ? imageUrl(pick) : '')

  async function choose(file: File | undefined) {
    if (!file) return
    setShrinking(true); setError('')
    try { setImage(await shrinkImage(file)) }
    catch (e) { setError(message(e)) }
    finally { setShrinking(false) }
  }

  async function submit() {
    const typed = newCategory.trim()
    // Reuses "Manga" when someone types "manga".
    const finalCategory = category === NEW_CATEGORY
      ? categories.find((c) => c.toLowerCase() === typed.toLowerCase()) ?? typed
      : category
    if (!title.trim()) { setError('Enter a title.'); return }
    if (!finalCategory) { setError('Enter a name for the new category.'); return }
    if (!preview) { setError('Choose a cover image.'); return }
    setSaving(true); setError('')
    try {
      await savePick(token, { id: pick?.id, title, category: finalCategory, genres, status, about, link, image: image?.dataUrl })
      onSaved()
    } catch (e) {
      setError(message(e))
      setSaving(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title={pick ? 'Edit pick' : 'Add pick'}
      footer={
        <>
          {error && <p role="alert" className="mb-3 rounded-2xl bg-neg-soft px-4 py-2.5 text-sm font-medium text-neg">{error}</p>}
          <Button size="lg" className="w-full" disabled={saving || shrinking} onClick={() => void submit()}>
            {saving ? <><Loader2 size={18} className="animate-spin" /> Saving…</> : 'Save pick'}
          </Button>
        </>
      }>
      <div className="space-y-5 py-2">
        <label className="flex cursor-pointer items-center gap-4 rounded-2xl bg-card-2 p-3 focus-within:ring-2 focus-within:ring-primary">
          <span className="grid h-28 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-card text-muted">
            {shrinking ? <Loader2 size={20} className="animate-spin" />
              : preview ? <img src={preview} alt="" className="h-full w-full object-cover" />
              : <ImagePlus size={22} />}
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] font-semibold">{preview ? 'Change cover image' : 'Choose cover image'}</span>
            <span className="mt-1 block text-[12px] text-muted">
              {image ? `Ready: ${Math.ceil(image.size / 1024)} KB` : 'Shrunk to under 100 KB automatically'}
            </span>
          </span>
          <input type="file" accept="image/*" className="sr-only" disabled={saving || shrinking}
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void choose(file) }} />
        </label>

        <label className="block">
          <span className="eyebrow">Title</span>
          <input className="field" value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} placeholder="Name of the comic" />
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block">
            <span className="eyebrow mb-2 block">Category</span>
            <select className="select w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value={NEW_CATEGORY}>+ New category</option>
            </select>
          </label>
          <label className="block">
            <span className="eyebrow mb-2 block">Status</span>
            <select className="select w-full" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Not set</option>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>

        {category === NEW_CATEGORY && (
          <label className="block">
            <span className="eyebrow">New category name</span>
            <input className="field" value={newCategory} maxLength={40} onChange={(e) => setNewCategory(e.target.value)} placeholder="e.g. Webtoon" />
          </label>
        )}

        <label className="block">
          <span className="eyebrow">Genres</span>
          <input className="field" value={genres} maxLength={150} onChange={(e) => setGenres(e.target.value)} placeholder="Action, fantasy" />
        </label>

        <label className="block">
          <span className="eyebrow">Details</span>
          <textarea className="field resize-none" rows={4} value={about} maxLength={2000} onChange={(e) => setAbout(e.target.value)} placeholder="What it’s about and why you like it" />
        </label>

        <label className="block">
          <span className="eyebrow">Where to read (optional)</span>
          <input type="url" inputMode="url" className="field" value={link} maxLength={1000} onChange={(e) => setLink(e.target.value)} placeholder="https://" />
        </label>
      </div>
    </Sheet>
  )
}
