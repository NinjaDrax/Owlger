/** Reads text from a photo or PDF, on this device. The heavy libraries load only when used. */

export interface TextLine { text: string; x: number; y: number; w: number; h: number; score: number }
export interface ScanResult { lines: TextLine[]; previews: string[] }
type Progress = (message: string) => void

const MAX_SIDE = 2000
const MAX_PAGES = 5

const toUrl = (c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.8)

/* ---------------- PaddleOCR ---------------- */

async function createEngine() {
  const { PaddleOCR } = await import('@paddleocr/paddleocr-js')
  return PaddleOCR.create({
    textDetectionModelName: 'PP-OCRv5_mobile_det',
    textRecognitionModelName: 'PP-OCRv5_mobile_rec',
    worker: true,
    // One thread works without special COOP/COEP headers on the site.
    ortOptions: { backend: 'wasm', numThreads: 1, simd: true },
  })
}

let engine: ReturnType<typeof createEngine> | undefined

function getEngine() {
  engine ??= createEngine().catch((e: unknown) => { engine = undefined; throw e })
  return engine
}

/** Frees the memory the models use. */
export function disposeOcr() {
  const e = engine
  engine = undefined
  void e?.then((x) => x.dispose()).catch(() => { /* already gone */ })
}

/** Points may arrive as [x, y] or { x, y }. */
function point(p: unknown): [number, number] {
  if (Array.isArray(p)) return [Number(p[0]), Number(p[1])]
  const o = p as { x: number; y: number }
  return [o.x, o.y]
}

async function recognize(canvas: HTMLCanvasElement): Promise<TextLine[]> {
  const ocr = await getEngine()
  const [result] = await ocr.predict(canvas)
  const boxes = result.items.map((i) => ({ text: i.text, score: i.score, pts: (i.poly as unknown[]).map(point) })).filter((b) => b.pts.length >= 4)

  // Straighten a slightly tilted photo using the typical slope of the text.
  const angles = boxes
    .map(({ pts: [a, b, , d] }) => ({ len: Math.hypot(b[0] - a[0], b[1] - a[1]), h: Math.hypot(d[0] - a[0], d[1] - a[1]), a: Math.atan2(b[1] - a[1], b[0] - a[0]) }))
    .filter((v) => v.len > v.h * 3)
    .map((v) => v.a)
    .sort((x, y) => x - y)
  const tilt = angles.length ? angles[Math.floor(angles.length / 2)] : 0
  const cos = Math.cos(-tilt), sin = Math.sin(-tilt)

  return boxes.map((b) => {
    const pts = b.pts.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos])
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    const x = Math.min(...xs), y = Math.min(...ys)
    return { text: b.text, score: b.score, x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  })
}

/* ---------------- Images ---------------- */

async function imageToCanvas(file: File): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('This image can’t be opened here. Try a JPG or PNG.') }
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return canvas
}

/* ---------------- PDFs ---------------- */

async function scanPdf(file: File, progress: Progress): Promise<ScanResult> {
  progress('Opening the PDF…')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { default: workerUrl } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const lines: TextLine[] = []
  const previews: string[] = []
  try {
    const doc = await task.promise
    if (doc.numPages > MAX_PAGES) throw new Error(`This PDF has ${doc.numPages} pages. The limit is ${MAX_PAGES}.`)
    let offset = 0
    for (let n = 1; n <= doc.numPages; n++) {
      progress(`Reading page ${n} of ${doc.numPages}…`)
      const page = await doc.getPage(n)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(3, MAX_SIDE / Math.max(size.width, size.height)) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await page.render({ canvas, viewport }).promise
      previews.push(toUrl(canvas))

      // Digital PDFs already contain exact text, so OCR is only needed for scans.
      const found: TextLine[] = []
      const content = await page.getTextContent()
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue
        const m = pdfjs.Util.transform(viewport.transform, it.transform) as number[]
        const h = Math.hypot(m[2], m[3]) || 10
        found.push({ text: it.str, x: m[4], y: m[5] - h, w: it.width * viewport.scale, h, score: 1 })
      }
      const enough = found.reduce((s, l) => s + l.text.trim().length, 0) > 40
      if (!enough) progress('Reading the scan. The first time needs a large download…')
      const pageLines = enough ? found : await recognize(canvas)
      for (const l of pageLines) lines.push({ ...l, y: l.y + offset })
      offset += canvas.height + 100
    }
  } finally { void task.destroy() }
  return { lines, previews }
}

export async function scanFile(file: File, progress: Progress): Promise<ScanResult> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return scanPdf(file, progress)
  progress('Preparing the photo…')
  const canvas = await imageToCanvas(file)
  progress('Reading the bill. The first time needs a large download…')
  return { lines: await recognize(canvas), previews: [toUrl(canvas)] }
}
