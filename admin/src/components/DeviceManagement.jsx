import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import axios from '@/lib/api'
import { Card, CardContent } from './ui/card'
import { Button } from './ui/button'
import ConfirmDialog from './ConfirmDialog'
import RowActionsMenu, { RowActionsMenuItem } from './RowActionsMenu'
import CopyTrackIdButton from './CopyTrackIdButton'
import { formatDisplayDateTimeFromUnixSeconds } from '@shared/formatDate'

function DeviceManagement({ active = true }) {
  const [devices, setDevices] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('all')
  const [sortBy, setSortBy] = useState('last_queue_attempt')
  const [sortDir, setSortDir] = useState('desc')
  const [selectedDevice, setSelectedDevice] = useState(null)
  const [queueHistory, setQueueHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [showHistoryModal, setShowHistoryModal] = useState(false)
  const [whitelistEnabled, setWhitelistEnabled] = useState(false)
  const [allowlistedIds, setAllowlistedIds] = useState(new Set())
  const [allowlistBusyId, setAllowlistBusyId] = useState(null)
  const [allowlistError, setAllowlistError] = useState(null)
  const [deviceActionError, setDeviceActionError] = useState(null)
  const [confirmBlock, setConfirmBlock] = useState(null)
  const [confirmResetAll, setConfirmResetAll] = useState(false)
  const [confirmBusy, setConfirmBusy] = useState(false)

  const loadAllowlistMeta = useCallback(async () => {
    try {
      const res = await axios.get('/api/admin/guest-whitelist')
      setWhitelistEnabled(!!res.data.enabled)
      const ids = new Set(
        (Array.isArray(res.data.entries) ? res.data.entries : [])
          .map((entry) => entry.fingerprint_id)
          .filter(Boolean)
      )
      setAllowlistedIds(ids)
      setAllowlistError(null)
    } catch (e) {
      setAllowlistError(e.response?.data?.error || 'Failed to load whitelist')
    }
  }, [])

  useEffect(() => {
    if (!active) return undefined
    loadDevices()
    loadAllowlistMeta()
    const interval = setInterval(() => {
      loadDevices()
      loadAllowlistMeta()
    }, 5000)
    return () => clearInterval(interval)
  }, [filter, sortBy, sortDir, active, loadAllowlistMeta])

  const loadDevices = async () => {
    try {
      const params = { sort: sortBy, order: sortDir }
      if (filter !== 'all') params.status = filter
      const res = await axios.get('/api/admin/devices', { params })
      setDevices(res.data.devices)
    } catch (e) { console.error(e) }
    finally { setLoading(false) }
  }

  const toggleSort = (column) => {
    if (sortBy === column) {
      setSortDir((dir) => (dir === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortBy(column)
      setSortDir('desc')
    }
  }

  const sortHeader = (column, label, className = '') => {
    const active = sortBy === column
    return (
      <th className={`whitespace-nowrap py-2 pr-3 text-left font-medium ${className}`.trim()} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          onClick={() => toggleSort(column)}
          className={`inline-flex items-center gap-1 rounded-sm text-left transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'text-primary' : 'text-foreground'}`}
        >
          <span>{label}</span>
          <span className="inline-block w-3 text-xs tabular-nums" aria-hidden="true">
            {active ? (sortDir === 'asc' ? '↑' : '↓') : ''}
          </span>
        </button>
      </th>
    )
  }

  const resetCooldown = async (id) => {
    setDeviceActionError(null)
    try {
      await axios.post(`/api/admin/devices/${id}/reset-cooldown`)
      loadDevices()
    } catch (e) {
      setDeviceActionError(e.response?.data?.error || 'Failed to reset cooldown.')
    }
  }

  const blockDevice = async (id, skipConfirm = false) => {
    if (!skipConfirm) {
      setDeviceActionError(null)
      setConfirmBlock(id)
      return
    }
    setDeviceActionError(null)
    setConfirmBusy(true)
    try {
      await axios.post(`/api/admin/devices/${id}/block`)
      setConfirmBlock(null)
      loadDevices()
    } catch (e) {
      setDeviceActionError(e.response?.data?.error || 'Failed to block device.')
    } finally {
      setConfirmBusy(false)
    }
  }

  const unblockDevice = async (id) => {
    setDeviceActionError(null)
    try {
      await axios.post(`/api/admin/devices/${id}/unblock`)
      loadDevices()
    } catch (e) {
      setDeviceActionError(e.response?.data?.error || 'Failed to unblock device.')
    }
  }

  const allowlistDevice = async (id) => {
    setAllowlistBusyId(id)
    setAllowlistError(null)
    try {
      await axios.post(`/api/admin/devices/${id}/allowlist`)
      await loadAllowlistMeta()
    } catch (e) {
      setAllowlistError(e.response?.data?.error || 'Failed to allow device')
    } finally {
      setAllowlistBusyId(null)
    }
  }

  const removeAllowlistDevice = async (id) => {
    setAllowlistBusyId(id)
    setAllowlistError(null)
    try {
      await axios.delete(`/api/admin/devices/${id}/allowlist`)
      await loadAllowlistMeta()
    } catch (e) {
      setAllowlistError(e.response?.data?.error || 'Failed to remove device from whitelist')
    } finally {
      setAllowlistBusyId(null)
    }
  }

  const resetAllCooldowns = async (skipConfirm = false) => {
    if (!skipConfirm) {
      setDeviceActionError(null)
      setConfirmResetAll(true)
      return
    }
    setDeviceActionError(null)
    setConfirmBusy(true)
    try {
      await axios.post('/api/admin/devices/reset-all-cooldowns')
      setConfirmResetAll(false)
      loadDevices()
    } catch (e) {
      setDeviceActionError(e.response?.data?.error || 'Failed to reset cooldowns.')
    } finally {
      setConfirmBusy(false)
    }
  }

  const formatTime = (ts) =>
    ts ? formatDisplayDateTimeFromUnixSeconds(ts, { fallback: 'Never' }) : 'Never'
  const formatDuration = (s) => s ? `${Math.floor(s / 60)}m ${s % 60}s` : '0s'

  const viewQueueHistory = async (id) => {
    setHistoryLoading(true)
    setShowHistoryModal(true)
    try {
      const res = await axios.get(`/api/admin/devices/${id}`, { params: { limit: 100 } })
      setSelectedDevice({ ...res.data.device, display_id: res.data.device.id })
      setQueueHistory(res.data.attempts || [])
    } catch (e) {
      setDeviceActionError(e.response?.data?.error || 'Failed to load queue history.')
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

  const deviceActionsMenu = (d) => (
    <RowActionsMenu
      label={`Actions for device ${d.display_id}`}
      busy={allowlistBusyId === d.id}
    >
      {({ close }) => (
        <>
          <RowActionsMenuItem close={close} onClick={() => viewQueueHistory(d.id)}>
            History
          </RowActionsMenuItem>
          {whitelistEnabled && !allowlistedIds.has(d.id) && (
            <RowActionsMenuItem
              close={close}
              disabled={allowlistBusyId === d.id}
              onClick={() => allowlistDevice(d.id)}
            >
              {allowlistBusyId === d.id ? 'Allowing…' : 'Allow'}
            </RowActionsMenuItem>
          )}
          {whitelistEnabled && allowlistedIds.has(d.id) && (
            <RowActionsMenuItem
              close={close}
              disabled={allowlistBusyId === d.id}
              onClick={() => removeAllowlistDevice(d.id)}
            >
              {allowlistBusyId === d.id ? 'Removing…' : 'Unwhitelist'}
            </RowActionsMenuItem>
          )}
          {d.status === 'blocked' ? (
            <RowActionsMenuItem close={close} onClick={() => unblockDevice(d.id)}>
              Unblock
            </RowActionsMenuItem>
          ) : (
            <>
              <RowActionsMenuItem
                close={close}
                disabled={!d.is_cooling_down}
                onClick={() => resetCooldown(d.id)}
              >
                Reset cooldown
              </RowActionsMenuItem>
              <RowActionsMenuItem
                close={close}
                destructive
                onClick={(e) => blockDevice(d.id, e.shiftKey)}
              >
                Block
              </RowActionsMenuItem>
            </>
          )}
        </>
      )}
    </RowActionsMenu>
  )

  if (loading) {
    return (
      <div className="w-full">
        <Card><CardContent className="py-12 text-center text-muted-foreground">Loading devices...</CardContent></Card>
      </div>
    )
  }

  return (
    <div className="w-full space-y-4">
      {allowlistError && (
        <p className="text-sm text-destructive" role="alert">
          {allowlistError}
        </p>
      )}
      {deviceActionError && (
        <p className="text-sm text-destructive" role="alert">
          {deviceActionError}
        </p>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center flex-wrap gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0">
          <label htmlFor="device-filter" className="text-sm font-medium sm:font-normal shrink-0">Filter</label>
          <select id="device-filter" value={filter} onChange={(e) => setFilter(e.target.value)} className="min-h-[44px] w-full rounded-md border bg-background px-3 py-2 text-base sm:h-9 sm:min-h-0 sm:w-auto sm:py-0 sm:text-sm">
            <option value="all">All Devices</option>
            <option value="active">Active</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>
        <Button
          variant="outline"
          onClick={(e) => resetAllCooldowns(e.shiftKey)}
          className="min-h-[44px] w-full px-3 leading-none shadow-none sm:h-9 sm:min-h-0 sm:w-auto"
          aria-label="Reset all cooldowns (hold Shift to skip confirm)"
        >
          Reset All Cooldowns
        </Button>
      </div>

      {devices.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">No devices found</CardContent>
        </Card>
      ) : (
        <>
          {/* Mobile: stacked cards (main has overflow-x-hidden, so tables cannot scroll) */}
          <div className="space-y-3 md:hidden">
            {devices.map((d) => (
              <Card key={d.id}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs text-muted-foreground" title={d.id}>{d.display_id}</p>
                      <p className="mt-0.5 truncate font-medium">{d.username || 'No username'}</p>
                    </div>
                    <div className="flex shrink-0 items-center justify-end gap-1.5">
                      <div className="flex flex-wrap justify-end gap-1">
                        <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${d.status === 'blocked' ? 'bg-destructive/20 text-destructive' : 'bg-primary/20 text-primary'}`}>
                          {d.status === 'blocked' ? 'BLOCKED' : 'ACTIVE'}
                        </span>
                        {d.is_cooling_down && (
                          <span className="inline-block rounded bg-muted px-2 py-0.5 text-xs">COOLING DOWN</span>
                        )}
                      </div>
                      {deviceActionsMenu(d)}
                    </div>
                  </div>
                  <dl className="grid grid-cols-1 gap-2 text-sm">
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
                      <dd className="text-right">{d.is_cooling_down ? formatDuration(d.cooldown_remaining) : 'None'}</dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Desktop table */}
          <Card className="hidden md:block">
            <CardContent className="pt-6">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[44rem] table-fixed text-sm">
                  <colgroup>
                    <col className="w-[10rem]" />
                    <col className="w-[8rem]" />
                    <col className="w-[10rem]" />
                    <col className="w-[9.5rem]" />
                    <col className="w-[9.5rem]" />
                    <col className="w-[6.5rem]" />
                    <col className="w-[4.5rem]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b">
                      {sortHeader('id', 'Device ID')}
                      {sortHeader('username', 'Username')}
                      {sortHeader('status', 'Status')}
                      {sortHeader('first_seen', 'First Seen')}
                      {sortHeader('last_queue_attempt', 'Last Activity')}
                      {sortHeader('cooldown_expires', 'Cooldown')}
                      <th className="whitespace-nowrap py-2 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {devices.map((d) => (
                      <tr key={d.id} className="border-b">
                        <td className="whitespace-nowrap py-2 pr-3 align-middle font-mono text-xs" title={d.id}>{d.display_id}</td>
                        <td className="truncate py-2 pr-3 align-middle">{d.username || '-'}</td>
                        <td className="whitespace-nowrap py-2 pr-3 align-middle">
                          <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${d.status === 'blocked' ? 'bg-destructive/20 text-destructive' : 'bg-primary/20 text-primary'}`}>
                            {d.status === 'blocked' ? 'BLOCKED' : 'ACTIVE'}
                          </span>
                          <span
                            className={`ml-1 inline-block rounded bg-muted px-2 py-0.5 text-xs ${d.is_cooling_down ? '' : 'invisible'}`}
                            aria-hidden={!d.is_cooling_down}
                          >
                            COOLING DOWN
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3 align-middle tabular-nums">{formatTime(d.first_seen)}</td>
                        <td className="whitespace-nowrap py-2 pr-3 align-middle tabular-nums">{formatTime(d.last_queue_attempt)}</td>
                        <td className="whitespace-nowrap py-2 pr-3 align-middle tabular-nums">
                          {d.is_cooling_down ? formatDuration(d.cooldown_remaining) : 'None'}
                        </td>
                        <td className="py-2 align-middle">
                          <div className="flex h-9 items-center justify-end">{deviceActionsMenu(d)}</div>
                        </td>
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
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={() => setShowHistoryModal(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="device-history-title"
            className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-xl border bg-card shadow-lg sm:rounded-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b p-4">
              <h2 id="device-history-title" className="font-semibold">Queue History</h2>
              <Button aria-label="Close queue history" variant="ghost" size="sm" onClick={() => setShowHistoryModal(false)}>×</Button>
            </div>
            {selectedDevice && (
              <div className="space-y-1 border-b p-4 text-sm">
                <div>
                  <strong>Device ID:</strong>{' '}
                  <span className="break-all font-mono text-xs">{selectedDevice.display_id || selectedDevice.id}</span>
                </div>
                {selectedDevice.username && <div><strong>Username:</strong> {selectedDevice.username}</div>}
                <div><strong>Status:</strong> {selectedDevice.status}</div>
                <div><strong>First Seen:</strong> {formatTime(selectedDevice.first_seen)}</div>
              </div>
            )}
            <div className="overflow-auto p-4">
              {historyLoading ? <div className="text-center text-muted-foreground">Loading...</div> :
                queueHistory.length === 0 ? <div className="text-center text-muted-foreground">No queue history</div> : (
                <>
                  <div className="space-y-3 md:hidden">
                    {queueHistory.map((a) => (
                      <div key={a.id} className="rounded-lg border border-border p-3 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 flex-1 font-medium leading-snug">{a.track_name || '-'}</p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <CopyTrackIdButton trackId={a.track_id} compact />
                            <span className="text-xs font-medium uppercase text-muted-foreground">{a.status}</span>
                          </div>
                        </div>
                        <p className="mt-1 text-muted-foreground">{a.artist_name || '-'}</p>
                        <p className="mt-2 text-xs tabular-nums text-muted-foreground">{formatTime(a.timestamp)}</p>
                        {a.error_message && (
                          <p className="mt-1 text-xs text-destructive">{a.error_message}</p>
                        )}
                      </div>
                    ))}
                  </div>
                  <table className="hidden w-full min-w-[40rem] text-sm md:table">
                    <thead>
                      <tr className="border-b">
                        <th className="whitespace-nowrap py-2 pr-3 text-left font-medium">Time</th>
                        <th className="whitespace-nowrap py-2 pr-3 text-left font-medium">Track</th>
                        <th className="whitespace-nowrap py-2 pr-3 text-left font-medium">Artist</th>
                        <th className="whitespace-nowrap py-2 pr-3 text-left font-medium">ID</th>
                        <th className="whitespace-nowrap py-2 pr-3 text-left font-medium">Status</th>
                        <th className="whitespace-nowrap py-2 text-left font-medium">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {queueHistory.map((a) => (
                        <tr key={a.id} className="border-b">
                          <td className="whitespace-nowrap py-2 pr-3 align-middle">{formatTime(a.timestamp)}</td>
                          <td className="max-w-[12rem] truncate py-2 pr-3 align-middle">{a.track_name || '-'}</td>
                          <td className="py-2 pr-3 align-middle">{a.artist_name || '-'}</td>
                          <td className="py-2 pr-3 align-middle">
                            <div className="flex h-9 items-center">
                              <CopyTrackIdButton trackId={a.track_id} compact />
                            </div>
                          </td>
                          <td className="whitespace-nowrap py-2 pr-3 align-middle"><span className="font-medium">{a.status}</span></td>
                          <td className="py-2 align-middle text-muted-foreground">{a.error_message || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      <ConfirmDialog
      open={!!confirmBlock}
      title="Block this device?"
      body="This device will no longer be able to queue songs. You can unblock it later from this page."
      confirmLabel="Block"
      danger
      busy={confirmBusy}
      onConfirm={() => blockDevice(confirmBlock, true)}
      onClose={() => !confirmBusy && setConfirmBlock(null)}
    />

    <ConfirmDialog
      open={confirmResetAll}
      title="Reset cooldowns for all devices?"
      body="This will clear the cooldown timer for every device immediately."
      confirmLabel="Reset all"
      danger
      busy={confirmBusy}
      onConfirm={() => resetAllCooldowns(true)}
      onClose={() => !confirmBusy && setConfirmResetAll(false)}
    />
    </div>
  )
}

export default DeviceManagement
