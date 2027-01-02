/** Green count pill for pending admin work (cap display at 9+). */
export function formatPendingCount(n) {
  const v = Math.max(0, Number(n) || 0)
  if (v <= 0) return null
  return v > 9 ? '9+' : String(v)
}

export default function PendingCountBadge({ count, className = '', ...props }) {
  const label = formatPendingCount(count)
  if (!label) return null
  return (
    <span
      className={
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ' +
        className
      }
      {...props}
    >
      {label}
    </span>
  )
}
