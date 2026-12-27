import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import PageHeader from './PageHeader'
import axios from '@/lib/api'
import { useDialog } from './DialogProvider'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'

function DeviceManagement() {
  const dialog = useDialog()
  const [devices, setDevices] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [sortBy, setSortBy] = useState('last_queue_attempt')
  const [selectedDevice, setSelectedDevice] = useState(null)
  const [queueHistory, setQueueHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)

  useEffect(() => {
    loadDevices()
    const interval = setInterval(loadDevices, 5000)
    return () => clearInterval(interval)
  }, [filter, sortBy])

  const loadDevices = async () => {
    try {
      const params = { sort: sortBy }
      if (filter !== 'all') params.status = filter
      const res = await axios.get('/api/admin/devices', { params })
      setDevices(res.data.devices)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  const resetCooldown = async (id) => {
    try {
      await axios.post(`/api/admin/devices/${id}/reset-cooldown`)
      loadDevices()
    } catch (e) { dialog.alert('Could not reset the cooldown', 'Try again in a moment.') }
  }

  const blockDevice = async (id) => {
    if (!(await dialog.confirm({ title: 'Block this device?', body: 'This device will not be able to queue songs until you unblock it.', confirmLabel: 'Block device', danger: true }))) return
    try {
      await axios.post(`/api/admin/devices/${id}/block`)
      loadDevices()
    } catch (e) { dialog.alert('Could not block this device', 'Try again in a moment.') }
  }

  const unblockDevice = async (id) => {
    try {
      await axios.post(`/api/admin/devices/${id}/unblock`)
      loadDevices()
    } catch (e) { dialog.alert('Could not unblock this device', 'Try again in a moment.') }
  }

  const resetAllCooldowns = async () => {
    if (!(await dialog.confirm({ title: 'Reset all cooldowns?', body: 'Every device can queue again right away.', confirmLabel: 'Reset cooldowns', danger: false }))) return
    try {
      await axios.post('/api/admin/devices/reset-all-cooldowns')
      loadDevices()
    } catch (e) { dialog.alert('Could not reset cooldowns', 'Try again in a moment.') }
  }

  const formatTime = (ts) => ts ? new Date(ts * 1000).toLocaleString() : 'Never'
  const formatDuration = (s) => s ? `${Math.floor(s / 60)}m ${s % 60}s` : '0s'

  const viewQueueHistory = async (id) => {
    setHistoryLoading(true)
    setShowHistoryModal(true)
    try {
      const res = await axios.get(`/api/admin/devices/${id}`, { params: { limit: 100 } })
      setSelectedDevice({ ...res.data.device, display_id: res.data.device.id.substring(0, 8) + '...' })
      setQueueHistory(res.data.attempts || [])
    } catch (e) {
      dialog.alert('Could not load queue history', 'Try again in a moment.')
      setShowHistoryModal(false)
    }
    finally { setHistoryLoading(false) }
  }

  useEffect(() => {
    if (!showHistoryModal) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setShowHistoryModal(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showHistoryModal])

  if (loading) return <Card><CardContent className="py-12 text-center text-muted-foreground">Loading devices...</CardContent></Card>

  const status = (d) => (
    <div className="flex flex-wrap gap-1">
      <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${d.status === 'blocked' ? 'bg-destructive/15 text-red-700 dark:text-red-300' : 'bg-primary/15 text-primary'}`}>
        {d.status === 'blocked' ? 'Blocked' : 'Active'}
      </span>
      {d.is_cooling_down && <span className="inline-block rounded bg-muted px-2 py-0.5 text-xs">Cooling down</span>}
    </div>
  )

  const actions = (d) => (
    <div className="flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" onClick={() => viewQueueHistory(d.id)}>History</Button>
      {d.status === 'blocked' ? (
        <Button size="sm" variant="outline" onClick={() => unblockDevice(d.id)}>Unblock</Button>
      ) : (
        <>
          <Button variant="outline" size="sm" onClick={() => resetCooldown(d.id)} disabled={!d.is_cooling_down}>Reset cooldown</Button>
          <Button variant="outline" size="sm" className="text-red-600 hover:bg-destructive/10 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300" onClick={() => blockDevice(d.id)}>Block</Button>
        </>
      )}
    </div>
  )

  return (
    <div className="w-full space-y-4">
      <PageHeader title="Devices" description="See who has used this queue and manage cooldowns and blocks." />
      <div className="flex flex-col flex-wrap gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <label htmlFor="device-filter" className="shrink-0 text-sm font-medium">Filter</label>
          <select id="device-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="admin-select sm:w-auto">
            <option value="all">All devices</option>
            <option value="active">Active</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <label htmlFor="device-sort" className="shrink-0 text-sm font-medium">Sort by</label>
          <select id="device-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="admin-select sm:w-auto">
            <option value="last_queue_attempt">Last activity</option>
            <option value="first_seen">First seen</option>
            <option value="cooldown_expires">Cooldown expiry</option>
          </select>
        </div>
        <Button variant="outline" onClick={resetAllCooldowns}>Reset all cooldowns</Button>
      </div>

      {devices.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">No devices found</CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3 md:hidden">
            {devices.map((d) => (
              <Card key={d.id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-muted-foreground" title={d.id}>{d.display_id}</p>
                      <p className="mt-0.5 truncate font-medium">{d.username || 'No username'}</p>
                    </div>
                    <div className="shrink-0">{status(d)}</div>
                  </div>
                  <dl className="grid gap-2 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">First seen</dt>
                      <dd className="text-right tabular-nums">{formatTime(d.first_seen)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Last activity</dt>
                      <dd className="text-right tabular-nums">{formatTime(d.last_queue_attempt)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">Cooldown</dt>
                      <dd className="text-right tabular-nums">{d.is_cooling_down ? formatDuration(d.cooldown_remaining) : 'None'}</dd>
                    </div>
                  </dl>
                  {actions(d)}
                </CardContent>
              </Card>
            ))}
          </div>
          <Card className="hidden md:block">
            <CardContent className="p-4 lg:p-6">
              <div className="overflow-x-auto">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Device ID</th>
                      <th>Username</th>
                      <th>Status</th>
                      <th>First seen</th>
                      <th>Last activity</th>
                      <th>Cooldown</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((d) => (
                      <tr key={d.id}>
                        <td className="font-mono text-xs" title={d.id}>{d.display_id}</td>
                        <td>{d.username || '-'}</td>
                        <td>{status(d)}</td>
                        <td className="tabular-nums">{formatTime(d.first_seen)}</td>
                        <td className="tabular-nums">{formatTime(d.last_queue_attempt)}</td>
                        <td className="tabular-nums">{d.is_cooling_down ? formatDuration(d.cooldown_remaining) : 'None'}</td>
                        <td>{actions(d)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {showHistoryModal && createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="history-title" onClick={() => setShowHistoryModal(false)}>
          <div className="dialog-enter flex max-h-[80dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border bg-background shadow-xl dark:bg-card dark:shadow-none" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b p-4">
              <h2 id="history-title" className="font-display text-lg font-semibold">Queue history</h2>
              <Button variant="ghost" size="sm" autoFocus aria-label="Close queue history" onClick={() => setShowHistoryModal(false)}><X className="h-4 w-4" aria-hidden /></Button>
            </div>
            {selectedDevice && !historyLoading && (
              <dl className="grid gap-x-6 gap-y-1 border-b p-4 text-sm sm:grid-cols-2">
                <div className="flex gap-2"><dt className="text-muted-foreground">Device ID</dt><dd className="font-mono text-xs leading-5">{selectedDevice.display_id}</dd></div>
                {selectedDevice.username && <div className="flex gap-2"><dt className="text-muted-foreground">Username</dt><dd>{selectedDevice.username}</dd></div>}
                <div className="flex gap-2"><dt className="text-muted-foreground">Status</dt><dd className="capitalize">{selectedDevice.status}</dd></div>
                <div className="flex gap-2"><dt className="text-muted-foreground">First seen</dt><dd className="tabular-nums">{formatTime(selectedDevice.first_seen)}</dd></div>
              </dl>
            )}
            <div className="min-h-0 flex-1 overflow-auto p-4">
              {historyLoading ? <div className="text-center text-muted-foreground">Loading...</div> :
                queueHistory.length === 0 ? <div className="text-center text-muted-foreground">No queue history</div> :
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Track</th>
                      <th>Artist</th>
                      <th>Status</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queueHistory.map((a) => (
                      <tr key={a.id}>
                        <td className="tabular-nums">{formatTime(a.timestamp)}</td>
                        <td>{a.track_name || '-'}</td>
                        <td>{a.artist_name || '-'}</td>
                        <td><span className="font-medium">{a.status}</span></td>
                        <td className="text-muted-foreground">{a.error_message || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

export default DeviceManagement
