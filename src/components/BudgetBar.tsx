/** Green while fine, amber from 80%, red once over. */
export function BudgetBar({ pct }: { pct: number }) {
  const color = pct > 100 ? 'var(--neg)' : pct >= 80 ? '#C98A2B' : 'var(--primary)'
  return (
    <div className="h-2 overflow-hidden rounded-full bg-card-2" aria-hidden>
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, pct)}%`, background: color }} />
    </div>
  )
}
