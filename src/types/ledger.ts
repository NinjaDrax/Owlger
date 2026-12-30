import type { CustomPalette } from '../theme/palettes'

export type AccountType = 'cash' | 'bank' | 'savings' | 'credit' | 'wallet' | 'other' | 'person'
export type TxType = 'expense' | 'income' | 'transfer'
export type Theme = 'system' | 'light' | 'dark'

export interface Account {
  id: string
  name: string
  type: AccountType
  startingBalance: number
  currency: string
  icon: string // emoji
  color: string
  createdAt: string
  archived?: boolean
}

export interface BillItem {
  name: string
  qty: number
  price: number // per unit
  amount: number // line total
}

/** An itemised shop bill. Stored inside the expense it belongs to. */
export interface Bill {
  shop: string
  items: BillItem[]
  tax: number
  discount: number
  total: number
  currency: string
}

/**
 * Single source of truth. Balances and analytics are always derived from these.
 * Transfers are stored as one record: accountId = from, toAccountId = to.
 */
export interface Transaction {
  id: string
  accountId: string
  toAccountId?: string
  type: TxType
  amount: number // always positive, in the (from) account's currency
  toAmount?: number // transfers between currencies: amount received, in the destination account's currency
  categoryId?: string
  description: string
  date: string // YYYY-MM-DD in local time
  notes?: string
  createdAt: string
  bill?: Bill
}

export interface Category {
  id: string
  name: string
  icon: string // emoji
  color: string
  type: 'expense' | 'income'
  parentId?: string
  custom?: boolean
}

/** Something that repeats. It becomes a transaction only when confirmed. */
export interface Recurring {
  id: string
  kind: 'recurring'
  type: 'expense' | 'income'
  description: string
  amount: number
  accountId: string
  categoryId?: string
  every: 'week' | 'month' | 'year'
  nextDate: string // YYYY-MM-DD
  day: number // original day of the month, so the 31st survives short months
  paused?: boolean
  createdAt: string
}

/** Planning records, told apart by `kind`. */
export type Rec = Recurring

export interface Settings {
  name: string
  /** Main currency: totals, analytics and reports are shown in this. */
  currency: string
  theme: Theme
  weekStart: 0 | 1 // 0 = Sunday, 1 = Monday
  dateFormat: 'short' | 'iso' | 'dmy'
  defaultAccountId?: string
  onboarded: boolean
  /** Colour palette id (built-in or custom). */
  palette?: string
  customPalettes?: CustomPalette[]
  /** Your account icon choices (emoji). Unset = the built-in set. */
  accountIcons?: string[]
  /** Monthly limit per main category id, in the main currency. */
  budgets?: Record<string, number>
}

export interface LedgerData {
  version: 1
  accounts: Account[]
  transactions: Transaction[]
  categories: Category[]
  records: Rec[]
  settings: Settings
}
