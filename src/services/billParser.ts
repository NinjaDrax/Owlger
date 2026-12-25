import type { TextLine } from './ocr'
import { today, toISODate } from '../utils/dates'

export interface ParsedItem { name: string; qty: number; price: number; amount: number; unsure: boolean }
export interface ParsedBill { shop: string; date?: string; items: ParsedItem[]; tax: number; discount: number; total: number; totalFound: boolean }

interface Row { text: string; h: number; score: number }
interface Num { v: number; dec: boolean }

const r2 = (n: number) => Math.round(n * 100) / 100

/* ---------------- Rows ---------------- */

function toRows(lines: TextLine[]): Row[] {
  const rows: { cy: number; h: number; cells: TextLine[] }[] = []
  for (const l of [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const cy = l.y + l.h / 2
    const row = rows[rows.length - 1]
    if (row && Math.abs(cy - row.cy) < Math.min(row.h, l.h) * 0.55) {
      row.cells.push(l)
      row.cy = row.cells.reduce((s, c) => s + c.y + c.h / 2, 0) / row.cells.length
      row.h = Math.max(row.h, l.h)
    } else rows.push({ cy, h: l.h, cells: [l] })
  }
  return rows.map((r) => ({
    text: r.cells.sort((a, b) => a.x - b.x).map((c) => c.text.trim()).join(' ').replace(/\s+/g, ' ').trim(),
    h: r.h,
    score: Math.min(...r.cells.map((c) => c.score)),
  })).filter((r) => r.text)
}

/* ---------------- Numbers ---------------- */

const NUM = /^(?:rs\.?|inr|aed|sar|qar|usd)?[₹$€£]?-?(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,3})?(?:\/-)?$/i
const NOISE = /^(?:x|×|@|=|\*|rs\.?|₹|inr|aed|pcs?\.?|nos?\.?|kgs?)$/i

function toNum(token: string): Num | null {
  const m = NUM.exec(token.replace(/[*|]/g, '').replace(/^[x×@]/i, ''))
  return m ? { v: Number(m[1].replace(/,/g, '') + (m[2] ?? '')), dec: !!m[2] } : null
}

/** Splits "Milk 2 28.00 56.00" into a name and the numbers at its end. */
function splitRow(text: string): { name: string; nums: Num[] } {
  const tokens = text.split(' ')
  const nums: Num[] = []
  let end = tokens.length
  while (end > 0) {
    const n = toNum(tokens[end - 1])
    if (n) nums.unshift(n)
    else if (!NOISE.test(tokens[end - 1])) break
    end--
  }
  const name = tokens.slice(0, end).join(' ').replace(/^\d{1,3}[.)]?\s+(?=\S*[^\d\s.])/, '').replace(/[\s:|-]+$/, '').trim()
  return { name, nums }
}

const lastNum = (text: string) => splitRow(text).nums.at(-1)

/* ---------------- What each row is ---------------- */

const META = /\b(gstin?|fssai|cin|phone|ph|tel|mob(ile)?|e-?mail|www|invoice|bill\s*(no|date|to)|receipt\s*no|order\s*no|token|cashier|counter|table|date|time|address|customer|thank|visit|upi|card|cash|change|tender(ed)?|paid|balance|hsn\s*summary)\b/i
const TITLE = /^(tax\s*)?(invoice|cash\s*(bill|memo)|receipt|estimate|bill|welcome|original|duplicate)\b/i
const STRONG_TOTAL = /\b(grand\s*total|net\s*(amount|amt|total|payable)|(amount|amt)\s*(due|payable)|total\s*(amount|amt|payable|due)|bill\s*(amount|amt|total)|payable)\b/i
const ANY_TOTAL = /\btotal\b/i
const NOT_TOTAL = /\b(sub|qty|quantity|items?|tax|gst|cgst|sgst|igst|vat|sav(ed|ings?)|discount|disc)\b/i
const SUBTOTAL = /\bsub\s*-?\s*total\b/i
const TAX = /\b(c\s?gst|s\s?gst|igst|utgst|gst|vat|tax|cess)\b/i
const NOT_TAX = /\b(taxable|tax\s*invoice|gstin|gst\s*(no|in|number)|before|excl)/i
const DISCOUNT = /\b(discount|disc|less|savings?|saved)\b/i
const ROUND = /\bround(ed|ing)?\s*(off)?\b/i

const HEADER_WORDS = [/\b(item|description|particulars?|product|name)\b/i, /\b(qty|quantity|qnty)\b/i, /\b(rate|price|mrp)\b/i, /\b(amount|amt|value|total)\b/i]
const isHeader = (t: string) => HEADER_WORDS.filter((w) => w.test(t)).length >= 2 && !lastNum(t)

/* ---------------- Date ---------------- */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function valid(y: number, m: number, d: number): string | undefined {
  const year = y < 100 ? 2000 + y : y
  const date = new Date(year, m - 1, d)
  if (year < 2000 || date.getMonth() !== m - 1 || date.getDate() !== d) return undefined
  const iso = toISODate(date)
  return iso <= today() ? iso : undefined
}

function findDate(rows: Row[]): string | undefined {
  for (const { text } of rows) {
    const iso = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(text)
    if (iso) { const v = valid(+iso[1], +iso[2], +iso[3]); if (v) return v }
    const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(text)
    if (dmy) {
      // Day first, as on Indian and Gulf bills. Month first only if that's the only valid reading.
      const v = valid(+dmy[3], +dmy[2], +dmy[1]) ?? valid(+dmy[3], +dmy[1], +dmy[2])
      if (v) return v
    }
    const named = /\b(\d{1,2})[-\s/]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s/,]*(\d{4}|\d{2})\b/i.exec(text)
    if (named) { const v = valid(+named[3], MONTHS.indexOf(named[2].toLowerCase()) + 1, +named[1]); if (v) return v }
  }
  return undefined
}

/* ---------------- Items ---------------- */

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.05, Math.abs(b) * 0.01)

function toItem(name: string, nums: Num[], qtyFirst: boolean, score: number): ParsedItem {
  const amount = nums[nums.length - 1].v
  const rest = nums.slice(0, -1)
  const make = (qty: number, price: number, sure: boolean): ParsedItem => ({ name, qty, price: r2(price), amount: r2(amount), unsure: !sure || score < 0.85 })

  // Best evidence: two numbers that multiply to the line total.
  for (let j = rest.length - 1; j > 0; j--) {
    for (let i = j - 1; i >= 0; i--) {
      if (rest[i].v > 0 && rest[j].v > 0 && near(rest[i].v * rest[j].v, amount)) {
        return qtyFirst ? make(rest[i].v, rest[j].v, true) : make(rest[j].v, rest[i].v, true)
      }
    }
  }
  if (rest.length === 1 && rest[0].v > 0) {
    const n = rest[0]
    if (near(n.v, amount)) return make(1, amount, true)
    if (!n.dec && n.v < 100) return make(n.v, amount / n.v, true)
    const qty = Math.round((amount / n.v) * 1000) / 1000
    if (qty >= 0.05 && qty <= 100) return make(qty, n.v, false)
  }
  return make(1, amount, rest.length === 0)
}

/* ---------------- The bill ---------------- */

export function parseBill(lines: TextLine[]): ParsedBill {
  const rows = toRows(lines)

  // Shop: the largest text near the top that isn't a title or contact line.
  const top = rows.slice(0, 7).filter((r) => (r.text.match(/\p{L}/gu)?.length ?? 0) >= 3 && !META.test(r.text) && !TITLE.test(r.text) && !isHeader(r.text)).slice(0, 4)
  const shop = top.length ? top.reduce((a, b) => (b.h > a.h * 1.15 ? b : a)).text.slice(0, 80) : ''

  const headerAt = rows.findIndex((r) => isHeader(r.text))
  const header = headerAt >= 0 ? rows[headerAt].text : ''
  const qtyAt = header.search(HEADER_WORDS[1]), rateAt = header.search(HEADER_WORDS[2])
  const qtyFirst = !(qtyAt >= 0 && rateAt >= 0 && rateAt < qtyAt)

  const items: ParsedItem[] = []
  const strong: number[] = [], weak: number[] = []
  let tax = 0, discount = 0
  let taxTotal: number | undefined
  let ended = false
  let pendingName = ''

  for (let i = headerAt + 1; i < rows.length; i++) {
    const { text, score } = rows[i]
    // A label may have its value on the next row.
    const value = () => lastNum(text)?.v ?? (rows[i + 1] && !splitRow(rows[i + 1].text).name ? lastNum(rows[i + 1].text)?.v : undefined)

    if (STRONG_TOTAL.test(text) && !SUBTOTAL.test(text)) { const v = value(); if (v) strong.push(v); ended = true; continue }
    if (SUBTOTAL.test(text)) { ended = true; continue }
    if (TAX.test(text)) {
      const v = lastNum(text)?.v
      if (v != null && !NOT_TAX.test(text)) { if (ANY_TOTAL.test(text)) taxTotal = v; else tax += v; ended = ended || items.length > 0 }
      continue
    }
    if (ROUND.test(text)) { ended = true; continue }
    if (DISCOUNT.test(text)) { const v = lastNum(text)?.v; if (v != null) discount += v; continue }
    if (ANY_TOTAL.test(text)) { const v = NOT_TOTAL.test(text) ? undefined : value(); if (v) weak.push(v); ended = true; continue }
    if (ended || META.test(text)) { pendingName = ''; continue }

    const { name, nums } = splitRow(text)
    const hasLetters = /\p{L}{2,}/u.test(name)
    if (!nums.length) { pendingName = hasLetters ? name : ''; continue }
    // Without a column header, only trust rows with a price-like number.
    if (headerAt < 0 && !nums[nums.length - 1].dec) continue
    const label = hasLetters ? name : pendingName
    pendingName = ''
    if (!label || nums[nums.length - 1].v <= 0) continue
    items.push(toItem(label.slice(0, 100), nums, qtyFirst, score))
  }

  const sum = r2(items.reduce((s, i) => s + i.amount, 0))
  const found = strong.length ? strong[strong.length - 1] : weak.length ? Math.max(...weak) : undefined
  return { shop, date: findDate(rows), items, tax: r2(taxTotal ?? tax), discount: r2(discount), total: r2(found ?? sum), totalFound: found != null }
}

/** True when the items explain the total, with or without tax added (1.00 allowed for rounding). */
export function addsUp(sum: number, tax: number, discount: number, total: number) {
  return [sum, sum - discount, sum + tax, sum + tax - discount].some((v) => Math.abs(v - total) <= 1)
}
