import { useState, useEffect, useMemo, useRef, useLayoutEffect } from 'react'
import axios from '@/lib/api'
import { useUrlSectionScroll } from '@/lib/useUrlSection'
import { cn } from '@/lib/utils'
import { Card, CardContent } from './ui/card'
import CopyTrackIdButton from './CopyTrackIdButton'
import { formatDisplayDate, formatDisplayDateTime, formatDisplayTime } from '@shared/formatDate.js'

const RANGES = [
  { id: '24h', label: '24h' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
]

const SECTIONS = [
  'summary', 'attempts', 'guest-activity', 'peak-hours', 'status-breakdown', 'failure-reasons', 'playback-outcomes',
  'top-tracks', 'top-artists', 'top-guests', 'prequeue-funnel', 'votes', 'bans', 'queue-depth'
]

const CHART_H = 420
const CHART_PAD = { top: 10, right: 10, bottom: 24, left: 10 }

/** Keep viewBox width = CSS width so stroke/text stay ~2px / 10px like the old chart. */
function useChartWidth(minWidth = 240) {
  const ref = useRef(null)
  const [width, setWidth] = useState(640)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const apply = (w) => setWidth(Math.max(minWidth, Math.round(w)))
    apply(el.getBoundingClientRect().width)
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (w) apply(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [minWidth])

  return [ref, width]
}

function formatBucketLabel(t, range) {
  const ms = t * 1000
  if (range === '24h') {
    return formatDisplayTime(ms)
  }
  return formatDisplayDate(ms)
}

function formatBucketTooltipDate(t, range) {
  const ms = t * 1000
  if (range === '24h') {
    return formatDisplayDateTime(ms)
  }
  return formatDisplayDate(ms)
}

function periodUnit(range) {
  return range === '24h' ? 'hour' : 'day'
}

function linePath(points, xAt, yAt, valueOf) {
  if (!points.length) return ''
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(2)} ${yAt(valueOf(p)).toFixed(2)}`)
    .join(' ')
}

function tipSideFor(xPct) {
  if (xPct >= 72) return 'right'
  if (xPct <= 28) return 'left'
  return 'center'
}

function ChartTooltip({ xPct, children }) {
  const side = tipSideFor(xPct)
  return (
    <div
      className="pointer-events-none absolute z-10 w-max max-w-[min(14rem,calc(100%-0.5rem))] whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1.5 text-xs text-foreground shadow-lg"
      style={
        side === 'right'
          ? { right: `${100 - xPct}%`, top: 4, transform: 'translateX(0.5rem)' }
          : side === 'left'
            ? { left: `${xPct}%`, top: 4, transform: 'translateX(-0.5rem)' }
            : { left: `${xPct}%`, top: 4, transform: 'translateX(-50%)' }
      }
    >
      {children}
    </div>
  )
}

function AttemptsChart({ buckets, range }) {
  const [hover, setHover] = useState(null)
  const [wrapRef, w] = useChartWidth()
  const unit = periodUnit(range)
  const series = [
    { key: 'ok', color: 'hsl(var(--primary))', value: (b) => b.success || 0 },
    { key: 'fail', color: 'hsl(var(--destructive))', value: (b) => b.failed || 0 },
  ]
  const max = Math.max(1, ...buckets.flatMap((b) => series.map((s) => s.value(b))))
  const h = CHART_H
  const pad = CHART_PAD
  const innerW = w - pad.left - pad.right
  const innerH = h - pad.top - pad.bottom
  const n = Math.max(buckets.length, 1)
  const step = n > 1 ? innerW / (n - 1) : 0
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.min(8, Math.floor(w / 72)))))

  const xAt = (i) => pad.left + (n > 1 ? i * step : innerW / 2)
  const yAt = (v) => pad.top + innerH - ((v || 0) / max) * innerH

  const tip = hover != null && buckets[hover]
    ? {
        date: formatBucketTooltipDate(buckets[hover].t, range),
        total: buckets[hover].total || 0,
        success: buckets[hover].success || 0,
        failed: buckets[hover].failed || 0,
        xPct: (xAt(hover) / w) * 100,
      }
    : null

  return (
    <div ref={wrapRef} className="relative overflow-visible" onMouseLeave={() => setHover(null)}>
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="block max-w-full"
        role="img"
        aria-label={`Queue attempts per ${unit}`}
      >
        <line
          x1={pad.left}
          y1={pad.top + innerH}
          x2={pad.left + innerW}
          y2={pad.top + innerH}
          className="stroke-border"
          strokeWidth="1"
        />
        {series.map((s) => {
          if (!buckets.length) return null
          return (
            <path
              key={s.key}
              d={linePath(buckets, xAt, yAt, s.value)}
              fill="none"
              stroke={s.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )
        })}
        {hover != null && buckets[hover] && (
          <line
            x1={xAt(hover)}
            y1={pad.top}
            x2={xAt(hover)}
            y2={pad.top + innerH}
            className="stroke-muted-foreground/50"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}
        {buckets.map((b, i) => (
          <g key={b.t}>
            {i % labelEvery === 0 && (
              <text
                x={xAt(i)}
                y={h - 8}
                textAnchor={i === 0 ? 'start' : xAt(i) > w - 30 ? 'end' : 'middle'}
                className="fill-muted-foreground"
                style={{ fontSize: 10 }}
              >
                {formatBucketLabel(b.t, range)}
              </text>
            )}
            {hover === i &&
              series.map((s) => (
                <circle
                  key={s.key}
                  cx={xAt(i)}
                  cy={yAt(s.value(b))}
                  r="3.5"
                  fill={s.color}
                  className="stroke-card"
                  strokeWidth="1.5"
                />
              ))}
            <rect
              x={n > 1 ? xAt(i) - step / 2 : pad.left}
              y={pad.top}
              width={n > 1 ? step : innerW}
              height={innerH}
              className="fill-transparent"
              onMouseEnter={() => setHover(i)}
            />
          </g>
        ))}
      </svg>
      {tip && (
        <ChartTooltip xPct={tip.xPct}>
          <div className="font-medium">
            {tip.date}
            <span className="ml-1 font-normal text-muted-foreground">(that {unit})</span>
          </div>
          <div className="mt-0.5 text-muted-foreground">
            that {unit}: <span className="tabular-nums text-foreground">{tip.total}</span>
            {' '}(<span className="tabular-nums text-primary">{tip.success}</span> ok
            {' · '}
            <span className="tabular-nums text-destructive">{tip.failed}</span> fail)
          </div>
        </ChartTooltip>
      )}
    </div>
  )
}

function StatusBars({ items, labelKey = 'status' }) {
  const total = Math.max(1, items.reduce((s, i) => s + i.count, 0))
  if (!items.length) {
    return <p className="text-sm text-muted-foreground">No data in this range.</p>
  }
  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const label = String(item[labelKey] ?? item.status ?? item.reason ?? '').replace(/_/g, ' ')
        const pct = (item.count / total) * 100
        return (
          <li key={label}>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="capitalize text-foreground">{label}</span>
              <span className="tabular-nums text-muted-foreground">{item.count}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-500',
                  label === 'success' ? 'bg-primary' : 'bg-muted-foreground/50'
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function RankedList({ items, empty, primary, secondary, value, trackId }) {
  if (!items?.length) {
    return <p className="text-sm text-muted-foreground">{empty}</p>
  }
  return (
    <ol className="space-y-0 divide-y divide-border">
      {items.map((item, i) => {
        const id = trackId?.(item)
        return (
          <li key={`${primary(item)}-${i}`} className="flex items-baseline gap-3 py-2">
            <span className="w-5 tabular-nums text-sm text-muted-foreground">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 min-w-0">
                <p className="truncate text-sm font-medium flex-1">{primary(item)}</p>
                {id ? <CopyTrackIdButton trackId={id} compact /> : null}
              </div>
              {secondary && (
                <p className="truncate text-xs text-muted-foreground">{secondary(item)}</p>
              )}
            </div>
            <span className="tabular-nums text-sm text-muted-foreground">{value(item)}</span>
          </li>
        )
      })}
    </ol>
  )
}

function PeakHoursChart({ hours }) {
  const peak = Math.max(0, ...(hours || []).map((h) => h.count || 0))
  if (!hours?.length || peak <= 0) {
    return <p className="text-sm text-muted-foreground">No attempts in this range.</p>
  }
  return (
    <div className="flex h-20 items-stretch gap-0.5">
      {hours.map((h) => {
        const pct = ((h.count || 0) / peak) * 100
        return (
          <div key={h.hour} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex min-h-0 w-full flex-1 items-end justify-center">
              <div
                className="w-full max-w-[10px] rounded-sm bg-primary/80"
                style={{ height: `${Math.max(pct, h.count ? 4 : 0)}%` }}
                title={`${h.hour}:00 UTC · ${h.count}`}
              />
            </div>
            <span className="h-3 text-[9px] leading-3 tabular-nums text-muted-foreground">
              {h.hour % 3 === 0 ? h.hour : ''}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function formatDepthValue(v) {
  const n = Number(v) || 0
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

function DepthChart({ series, range }) {
  const [hover, setHover] = useState(null)
  const [wrapRef, w] = useChartWidth()
  const buckets = series || []
  const max = Math.max(1, ...buckets.map((b) => b.pending_avg || 0))
  const h = CHART_H
  const pad = CHART_PAD
  const innerW = w - pad.left - pad.right
  const innerH = h - pad.top - pad.bottom
  const n = Math.max(buckets.length, 1)
  const step = n > 1 ? innerW / (n - 1) : 0
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.min(8, Math.floor(w / 72)))))
  const xAt = (i) => pad.left + (n > 1 ? i * step : innerW / 2)
  const yAt = (v) => pad.top + innerH - ((v || 0) / max) * innerH
  const unit = periodUnit(range)

  if (!buckets.length) {
    return <p className="text-sm text-muted-foreground">Depth samples will appear after about a minute of activity.</p>
  }

  const tip = hover != null && buckets[hover]
    ? {
        date: formatBucketTooltipDate(buckets[hover].t, range),
        pending: buckets[hover].pending_avg || 0,
        xPct: (xAt(hover) / w) * 100,
      }
    : null

  return (
    <div ref={wrapRef} className="relative overflow-visible" onMouseLeave={() => setHover(null)}>
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        className="block max-w-full"
        role="img"
        aria-label="Average pending queue depth"
      >
        <line
          x1={pad.left}
          y1={pad.top + innerH}
          x2={pad.left + innerW}
          y2={pad.top + innerH}
          className="stroke-border"
          strokeWidth="1"
        />
        <path
          d={linePath(buckets, xAt, yAt, (b) => b.pending_avg || 0)}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {hover != null && buckets[hover] && (
          <line
            x1={xAt(hover)}
            y1={pad.top}
            x2={xAt(hover)}
            y2={pad.top + innerH}
            className="stroke-muted-foreground/50"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}
        {buckets.map((b, i) => (
          <g key={b.t}>
            {i % labelEvery === 0 && (
              <text
                x={xAt(i)}
                y={h - 8}
                textAnchor={i === 0 ? 'start' : xAt(i) > w - 30 ? 'end' : 'middle'}
                className="fill-muted-foreground"
                style={{ fontSize: 10 }}
              >
                {formatBucketLabel(b.t, range)}
              </text>
            )}
            {hover === i && (
              <circle
                cx={xAt(i)}
                cy={yAt(b.pending_avg || 0)}
                r="3.5"
                fill="hsl(var(--primary))"
                className="stroke-card"
                strokeWidth="1.5"
              />
            )}
            <rect
              x={n > 1 ? xAt(i) - step / 2 : pad.left}
              y={pad.top}
              width={n > 1 ? step : innerW}
              height={innerH}
              className="fill-transparent"
              onMouseEnter={() => setHover(i)}
            />
          </g>
        ))}
      </svg>
      {tip && (
        <ChartTooltip xPct={tip.xPct}>
          <div className="font-medium">
            {tip.date}
            <span className="ml-1 font-normal text-muted-foreground">(that {unit})</span>
          </div>
          <div className="mt-0.5 text-muted-foreground">
            avg pending:{' '}
            <span className="tabular-nums text-foreground">{formatDepthValue(tip.pending)}</span>
          </div>
        </ChartTooltip>
      )}
    </div>
  )
}

function MetricGrid({ items, cols }) {
  const colClass =
    cols === 3
      ? 'grid-cols-3'
      : cols === 2
        ? 'grid-cols-2'
        : 'grid-cols-2 sm:grid-cols-4'
  return (
    <div className={cn('grid gap-3 text-sm', colClass)}>
      {items.map((m) => (
        <div key={m.label}>
          <p className="text-muted-foreground">{m.label}</p>
          <p className="mt-0.5 font-display text-lg font-semibold tabular-nums">{m.value}</p>
          {m.hint && <p className="mt-0.5 text-xs text-muted-foreground">{m.hint}</p>}
        </div>
      ))}
    </div>
  )
}

function SectionCard({ section, title, subtitle, children, className }) {
  return (
    <Card id={`stats-${section}`} className={cn('min-w-0 scroll-mt-4', className)}>
      <CardContent className="pt-5 pb-5">
        {(title || subtitle) && (
          <div className="mb-3">
            {title && <h3 className="font-display text-base font-semibold">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
          </div>
        )}
        {children}
      </CardContent>
    </Card>
  )
}

function Stats({ active = true }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState('7d')
  useEffect(() => {
    if (!active) return undefined
    let cancelled = false
    const load = async () => {
      try {
        const res = await axios.get('/api/admin/stats', { params: { range } })
        if (!cancelled) setStats(res.data)
      } catch (e) {
        console.error(e)
        if (!cancelled) setStats(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    setLoading(true)
    load()
    const i = setInterval(load, 5000)
    return () => {
      cancelled = true
      clearInterval(i)
    }
  }, [range, active])

  useUrlSectionScroll(SECTIONS, { prefix: 'stats-', ready: !!stats, active })

  const successRate = useMemo(() => {
    if (!stats?.queue_attempts?.total) return 0
    return ((stats.queue_attempts.successful / stats.queue_attempts.total) * 100).toFixed(1)
  }, [stats])

  if (loading && !stats) {
    return (
      <div className="panel-enter w-full">
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">Loading statistics…</CardContent>
        </Card>
      </div>
    )
  }
  if (!stats) {
    return (
      <div className="panel-enter w-full">
        <Card>
          <CardContent className="py-12 text-center text-destructive">Failed to load statistics</CardContent>
        </Card>
      </div>
    )
  }

  const buckets = stats.series?.buckets || []
  const insights = stats.insights || {}
  const breakdown = stats.breakdown || {}
  const seriesRange = stats.series?.range || range
  const unit = periodUnit(seriesRange)
  const outcomesTotal =
    (breakdown.queue_outcomes?.played || 0) +
    (breakdown.queue_outcomes?.skipped || 0) +
    (breakdown.queue_outcomes?.removed || 0)
  const prequeueTotal =
    (breakdown.prequeue?.pending || 0) +
    (breakdown.prequeue?.approved || 0) +
    (breakdown.prequeue?.declined || 0)
  const rangePills = (
    <div className="flex gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="Time range">
      {RANGES.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => setRange(r.id)}
          aria-pressed={range === r.id}
          className={cn(
            'rounded-md px-2.5 py-1 text-sm font-medium transition-colors',
            range === r.id
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {r.label}
        </button>
      ))}
    </div>
  )

  return (
    <div className="panel-enter w-full space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight">Statistics</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Live queue health for this instance.
          </p>
        </div>
        {rangePills}
      </div>

      <div id="stats-summary" className="grid scroll-mt-4 gap-3 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-5 pb-5">
            <p className="text-sm font-medium text-muted-foreground">Success rate</p>
            <p className="mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight text-primary">
              {successRate}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-5">
            <p className="text-sm font-medium text-muted-foreground">
              Successful queues
            </p>
            <p className="mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight">
              {stats.queue_attempts.successful}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              of {stats.queue_attempts.total} attempts
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5 pb-5">
            <p className="text-sm font-medium text-muted-foreground">Active devices</p>
            <p className="mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight">
              {stats.devices.active}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {stats.devices.blocked} blocked · {stats.devices.cooling_down} cooling down
            </p>
          </CardContent>
        </Card>
      </div>

      <SectionCard
        section="attempts"
        title={`Attempts per ${unit}`}
        subtitle={`Counts in each ${unit}, not a running total`}
      >
        <div className="mt-1 overflow-visible rounded-lg border border-border/80 bg-muted/20 px-3 pt-3 pb-1">
          <AttemptsChart buckets={buckets} range={seriesRange} />
            <div className="mt-2 flex gap-4 px-1 pb-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-primary" /> Success
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-destructive/70" /> Failure
              </span>
            </div>
        </div>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard section="guest-activity" title="Guest activity">
          <MetricGrid
            items={[
              { label: 'Unique guests', value: insights.unique_guests ?? 0 },
              { label: 'Avg songs / guest', value: insights.avg_songs_per_guest ?? 0 },
              { label: 'Repeat rate', value: `${insights.repeat_rate_pct ?? 0}%`, hint: 'Same guest + track again' },
              {
                label: 'New vs returning',
                value: `${insights.devices_new ?? 0} / ${insights.devices_returning ?? 0}`,
                hint: 'First seen in range / queued but older',
              },
            ]}
          />
        </SectionCard>
        <SectionCard
          section="peak-hours"
          title="Peak hours (UTC)"
          subtitle={`Busiest: ${String(insights.peak_hour?.hour ?? 0).padStart(2, '0')}:00 · ${insights.peak_hour?.count ?? 0} attempts`}
        >
          <PeakHoursChart hours={insights.peak_hours || []} />
        </SectionCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SectionCard section="status-breakdown" title="Status breakdown">
          <StatusBars items={stats.breakdown?.by_status || []} />
        </SectionCard>
        <SectionCard section="failure-reasons" title="Failure reasons">
          <StatusBars items={breakdown.top_errors || []} labelKey="reason" />
        </SectionCard>
        <SectionCard section="playback-outcomes" title="Playback outcomes" className="md:col-span-2 xl:col-span-1">
          {outcomesTotal === 0 ? (
            <p className="text-sm text-muted-foreground">No finished SpotiQueue items in this range.</p>
          ) : (
            <StatusBars
              items={[
                { status: 'played', count: breakdown.queue_outcomes?.played || 0 },
                { status: 'skipped', count: breakdown.queue_outcomes?.skipped || 0 },
                { status: 'removed', count: breakdown.queue_outcomes?.removed || 0 },
              ].filter((i) => i.count > 0)}
            />
          )}
        </SectionCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <SectionCard section="top-tracks" title="Top queued tracks">
          <RankedList
            items={breakdown.top_tracks || []}
            empty="No successful queues in this range."
            primary={(t) => t.track_name}
            secondary={(t) => t.artist_name}
            value={(t) => t.count}
            trackId={(t) => t.track_id}
          />
        </SectionCard>
        <SectionCard section="top-artists" title="Top artists">
          <RankedList
            items={breakdown.top_artists || []}
            empty="No successful queues in this range."
            primary={(t) => t.artist_name}
            value={(t) => t.count}
          />
        </SectionCard>
        <SectionCard section="top-guests" title="Top guests" className="md:col-span-2 xl:col-span-1">
          <RankedList
            items={breakdown.top_guests || []}
            empty="No successful queues in this range."
            primary={(t) => t.username || t.display_id || t.fingerprint_id}
            secondary={(t) => (t.username ? t.display_id : null)}
            value={(t) => t.count}
          />
        </SectionCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard section="prequeue-funnel" title="Prequeue funnel">
          {prequeueTotal === 0 ? (
            <p className="text-sm text-muted-foreground">No prequeue activity in this range.</p>
          ) : (
            <StatusBars
              items={[
                { status: 'pending', count: breakdown.prequeue?.pending || 0 },
                { status: 'approved', count: breakdown.prequeue?.approved || 0 },
                { status: 'declined', count: breakdown.prequeue?.declined || 0 },
              ].filter((i) => i.count > 0)}
            />
          )}
        </SectionCard>
        <SectionCard section="votes" title="Votes">
          <MetricGrid
            cols={3}
            items={[
              { label: 'Upvotes', value: breakdown.votes?.up ?? 0 },
              { label: 'Downvotes', value: breakdown.votes?.down ?? 0 },
              { label: 'Net', value: breakdown.votes?.net ?? 0 },
            ]}
          />
          <div className="mt-4">
            <p className="mb-2 text-sm font-medium text-muted-foreground">
              Top upvoted
            </p>
            <RankedList
              items={breakdown.votes?.top_tracks || []}
              empty="No votes in this range."
              primary={(t) => t.track_name}
              secondary={(t) => t.artist_name}
              value={(t) => (t.net > 0 ? `+${t.net}` : t.net)}
              trackId={(t) => t.track_id}
            />
          </div>
        </SectionCard>
        <SectionCard section="bans" title="Bans">
          <MetricGrid
            cols={2}
            items={[
              { label: 'Banned tracks', value: breakdown.bans?.banned_track_count ?? 0 },
              {
                label: 'Blocked attempts',
                value: breakdown.bans?.blocked_attempts ?? 0,
                hint: 'Device blocks / not-allowed in range',
              },
            ]}
          />
        </SectionCard>
      </div>

      <SectionCard
        section="queue-depth"
        title="Queue depth"
        subtitle="Live SpotiQueue list size, plus average pending depth over the range (sampled each minute)."
      >
        <MetricGrid
          cols={3}
          items={[
            { label: 'Pending now', value: breakdown.queue_depth_live?.pending ?? 0 },
            { label: 'Handed off', value: breakdown.queue_depth_live?.handed_off ?? 0 },
            { label: 'Playing', value: breakdown.queue_depth_live?.playing ?? 0 },
          ]}
        />
        <div className="mt-4 overflow-visible rounded-lg border border-border/80 bg-muted/20 px-3 pt-3 pb-1">
          <DepthChart series={breakdown.queue_depth_series || []} range={seriesRange} />
        </div>
      </SectionCard>

      <Card>
        <CardContent className="pt-5 pb-5">
          <MetricGrid
            items={[
              { label: 'Total devices', value: stats.devices.total },
              { label: 'Blocked', value: stats.devices.blocked },
              { label: 'In cooldown', value: stats.devices.cooling_down },
              { label: 'Failed attempts', value: stats.queue_attempts.failed ?? 0 },
            ]}
          />
        </CardContent>
      </Card>
    </div>
  )
}

export default Stats
