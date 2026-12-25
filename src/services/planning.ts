import type { Category, Rec, Recurring, Transaction } from '../types/ledger'
import { addDays, fromISODate, toISODate, today } from '../utils/dates'
import { categoryBreakdown, type Range } from './calculations'

/* ---------------- Recurring ---------------- */

export const EVERY: { value: Recurring['every']; label: string }[] = [
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
]

/** The date after this one. Remembers the original day, so the 31st returns after a short month. */
export function nextAfter(r: Recurring): string {
  if (r.every === 'week') return addDays(r.nextDate, 7)
  const d = fromISODate(r.nextDate)
  const year = d.getFullYear() + (r.every === 'year' ? 1 : 0)
  const month = d.getMonth() + (r.every === 'month' ? 1 : 0)
  const last = new Date(year, month + 1, 0).getDate()
  return toISODate(new Date(year, month, Math.min(r.day, last)))
}

export const recurringOf = (records: Rec[]) =>
  records.filter((r): r is Recurring => r.kind === 'recurring').sort((a, b) => a.nextDate.localeCompare(b.nextDate))

export const dueNow = (records: Rec[]) => recurringOf(records).filter((r) => !r.paused && r.nextDate <= today())

/* ---------------- Budgets ---------------- */

export interface BudgetStatus { category: Category; limit: number; spent: number; pct: number }

/** Spending against each main category's monthly limit. Expects amounts in the main currency. */
export function budgetStatus(txs: Transaction[], cats: Category[], budgets: Record<string, number> | undefined, month: Range): BudgetStatus[] {
  const spent = new Map(categoryBreakdown(txs, month, cats).map((s) => [s.id, s.amount]))
  return cats.filter((c) => c.type === 'expense' && !c.parentId).map((category) => {
    const limit = budgets?.[category.id] ?? 0
    const used = spent.get(category.id) ?? 0
    return { category, limit, spent: used, pct: limit > 0 ? (used / limit) * 100 : 0 }
  })
}
