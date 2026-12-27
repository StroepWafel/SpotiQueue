import { useState, useEffect } from 'react'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import PageHeader from './PageHeader'

function Stats() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async () => {
      try {
        const res = await axios.get('/api/admin/stats')
        setStats(res.data)
      } catch (e) { console.error(e) }
      finally { setLoading(false) }
    }
    load()
    const i = setInterval(load, 5000)
    return () => clearInterval(i)
  }, [])

  if (loading) return <Card><CardContent className="py-12 text-center text-muted-foreground">Loading statistics...</CardContent></Card>
  if (!stats) return <Card><CardContent className="py-12 text-center text-red-600 dark:text-red-400" role="alert">Failed to load statistics</CardContent></Card>

  const successRate = stats.queue_attempts.total > 0
    ? ((stats.queue_attempts.successful / stats.queue_attempts.total) * 100).toFixed(1)
    : 0

  const cards = [
    { label: 'Success rate', value: `${successRate}%`, accent: true },
    { label: 'Successful queues', value: stats.queue_attempts.successful, note: `of ${stats.queue_attempts.total} attempts` },
    { label: 'Total queue attempts', value: stats.queue_attempts.total },
    { label: 'Total devices', value: stats.devices.total },
    { label: 'Active devices', value: stats.devices.active },
    { label: 'Blocked devices', value: stats.devices.blocked },
    { label: 'In cooldown', value: stats.devices.cooling_down }
  ]

  return (
    <div className="w-full space-y-5">
      <PageHeader title="Statistics" description="Activity at a glance." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <CardContent className="p-5">
              <p className="text-sm font-medium text-muted-foreground">{c.label}</p>
              <p className={`mt-1 font-display text-3xl font-semibold tabular-nums tracking-tight ${c.accent ? 'text-primary' : ''}`}>{c.value}</p>
              {c.note && <p className="mt-1 text-xs text-muted-foreground">{c.note}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

export default Stats
