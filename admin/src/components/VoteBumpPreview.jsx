import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { cn } from '@/lib/utils'
import { formatVoteBumpLadderVotes } from '@shared/voteBumpLadderFormat.js'

export const VOTE_BUMP_FIRST_THRESHOLD_MIN = 1
export const VOTE_BUMP_FIRST_THRESHOLD_MAX = 1000
export const VOTE_BUMP_GROWTH_MIN = 1.1
export const VOTE_BUMP_GROWTH_MAX = 100
export const VOTE_BUMP_MAX_STEPS_MIN = 1
export const VOTE_BUMP_MAX_STEPS_MAX = 10

export function buildVoteBumpPreviewFromDraft(draft) {
  const firstThreshold = clampVoteBumpFirstThreshold(draft?.vote_bump_first_threshold)
  const growth = clampVoteBumpGrowth(draft?.vote_bump_growth)
  const maxSteps = clampVoteBumpMaxSteps(draft?.vote_bump_max_steps)
  if (maxSteps < 1) return []
  const rows = []
  for (let n = 1; n <= maxSteps; n++) {
    rows.push({
      votes: Math.round(firstThreshold * growth ** (n - 1)),
      places: n
    })
  }
  return rows
}

const VOTE_BUMP_LADDER_ROW =
  'flex min-h-[4rem] items-center justify-center px-4 py-1 text-sm tabular-nums'

const VOTE_BUMP_COLUMN_GAP_SM = 8
const VOTE_BUMP_COLUMN_GAP_LG = 12
const VOTE_BUMP_COLUMN_MIN_PX = 64

export function estimateVoteBumpColumnWidth(rows) {
  if (!rows.length) return VOTE_BUMP_COLUMN_MIN_PX
  const longestSuffix = Math.max(
    ...rows.map((row) => formatVoteBumpLadderVotes(row.votes).length),
    ...rows.map((row) => `±${row.places}`.length)
  )
  return Math.max(VOTE_BUMP_COLUMN_MIN_PX, Math.ceil(24 + longestSuffix * 8))
}

export function voteBumpColumnsThatFit(availableWidth, rowCount, columnWidth) {
  if (rowCount < 1 || availableWidth < columnWidth) return Math.max(0, rowCount > 0 ? 1 : 0)
  const gap =
    typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches
      ? VOTE_BUMP_COLUMN_GAP_LG
      : VOTE_BUMP_COLUMN_GAP_SM
  const slot = columnWidth + gap
  const fit = Math.floor((availableWidth + gap) / slot)
  return Math.max(1, Math.min(rowCount, fit))
}

export function VoteBumpPreview({ rows, className, embedded = false }) {
  const containerRef = useRef(null)
  const labelRef = useRef(null)
  const columnWidth = useMemo(() => estimateVoteBumpColumnWidth(rows), [rows])
  const [visibleCount, setVisibleCount] = useState(() => rows.length)
  const rowLabels = ['Step', 'Votes', 'Places']

  const recomputeVisibleColumns = useCallback(() => {
    const root = containerRef.current
    const label = labelRef.current
    if (!root || !rows.length) {
      setVisibleCount(0)
      return
    }
    const labelGap =
      typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches
        ? VOTE_BUMP_COLUMN_GAP_LG
        : VOTE_BUMP_COLUMN_GAP_SM
    const labelW = label?.offsetWidth ?? 0
    const available = root.clientWidth - labelW - labelGap
    setVisibleCount(voteBumpColumnsThatFit(available, rows.length, columnWidth))
  }, [rows.length, columnWidth])

  useEffect(() => {
    recomputeVisibleColumns()
    const root = containerRef.current
    if (!root) return undefined
    const observer = new ResizeObserver(() => recomputeVisibleColumns())
    observer.observe(root)
    window.addEventListener('resize', recomputeVisibleColumns)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', recomputeVisibleColumns)
    }
  }, [recomputeVisibleColumns])

  const visibleRows = rows.slice(0, visibleCount)
  const hiddenCount = rows.length - visibleRows.length
  const lastRow = rows[rows.length - 1]

  return (
    <div
      ref={containerRef}
      className={cn(
        'w-full max-w-full',
        embedded ? '' : 'rounded-xl border border-border/60 bg-muted/10 p-3',
        className
      )}
    >
      <p className="mb-2.5 text-xs font-medium text-muted-foreground">Bump ladder preview</p>
      <div className="flex min-w-0 items-start gap-x-2 sm:gap-x-3" role="table" aria-label="Bump ladder preview">
        <div ref={labelRef} className="flex shrink-0 flex-col gap-0" role="rowgroup">
          {rowLabels.map((label) => (
            <div
              key={label}
              className={cn(VOTE_BUMP_LADDER_ROW, 'justify-end pr-2 text-xs font-medium text-muted-foreground')}
              role="rowheader"
            >
              {label}
            </div>
          ))}
        </div>
        <div className="flex min-w-0 gap-x-2 overflow-hidden sm:gap-x-3" role="rowgroup">
          {visibleRows.map((row, index) => (
            <div
              key={row.places}
              className="shrink-0 overflow-hidden rounded-lg border border-border/40 bg-background/70"
              style={{ width: columnWidth, minWidth: columnWidth }}
              role="columnheader"
              aria-label={`Step ${index + 1}`}
            >
              <div className={VOTE_BUMP_LADDER_ROW}>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                  {index + 1}
                </span>
              </div>
              <div
                className={cn(VOTE_BUMP_LADDER_ROW, 'border-t border-border/40')}
                title={`±${row.votes} votes`}
              >
                <span className="font-medium text-foreground">{formatVoteBumpLadderVotes(row.votes)}</span>
              </div>
              <div className={cn(VOTE_BUMP_LADDER_ROW, 'border-t border-border/40')}>
                <span className="font-medium text-foreground">±{row.places}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {hiddenCount > 0 && lastRow ? (
        <p className="mt-2 text-xs leading-snug text-muted-foreground">
          +{hiddenCount} more {hiddenCount === 1 ? 'step' : 'steps'} (up to ±{lastRow.places}{' '}
          {lastRow.places === 1 ? 'place' : 'places'} at {formatVoteBumpLadderVotes(lastRow.votes)} votes)
        </p>
      ) : null}
    </div>
  )
}

/** Trim growth to 1 decimal place for display and input. */
export function clampVoteBumpFirstThreshold(value) {
  const n = parseInt(value, 10)
  if (!Number.isFinite(n)) return 3
  return Math.min(VOTE_BUMP_FIRST_THRESHOLD_MAX, Math.max(VOTE_BUMP_FIRST_THRESHOLD_MIN, n))
}

export function clampVoteBumpGrowth(value) {
  const n = parseFloat(value)
  if (!Number.isFinite(n)) return 3.3
  const clamped = Math.min(VOTE_BUMP_GROWTH_MAX, Math.max(VOTE_BUMP_GROWTH_MIN, n))
  return Math.round(clamped * 10) / 10
}

export function clampVoteBumpMaxSteps(value) {
  const n = parseInt(value, 10)
  if (!Number.isFinite(n)) return 3
  return Math.min(VOTE_BUMP_MAX_STEPS_MAX, Math.max(VOTE_BUMP_MAX_STEPS_MIN, n))
}

export function formatGrowthValue(value) {
  if (value == null || value === '') return '3.3'
  const n = parseFloat(value)
  if (!Number.isFinite(n)) return String(value)
  return clampVoteBumpGrowth(n).toFixed(1)
}

export function normalizeGrowthInput(raw) {
  if (raw === '' || /\.$/.test(String(raw))) return String(raw)
  const n = parseFloat(raw)
  if (!Number.isFinite(n)) return String(raw)
  return formatGrowthValue(raw)
}

export function normalizeVoteBumpDraft(config) {
  const next = { ...config }
  if (next.vote_bump_first_threshold != null) {
    next.vote_bump_first_threshold = String(clampVoteBumpFirstThreshold(next.vote_bump_first_threshold))
  }
  if (next.vote_bump_growth != null) {
    next.vote_bump_growth = formatGrowthValue(next.vote_bump_growth)
  }
  if (next.vote_bump_max_steps != null) {
    next.vote_bump_max_steps = String(clampVoteBumpMaxSteps(next.vote_bump_max_steps))
  }
  return next
}
