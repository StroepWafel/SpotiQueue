import { useState } from 'react'
import axios, { deleteOwnedInstance, getDashboardUrl, getInstanceSlug } from '@/lib/api'
import { Button } from './ui/button'
import ConfirmDialog from './ConfirmDialog'
import { useUrlSectionScroll } from '@/lib/useUrlSection'

const SECTIONS = ['reset-settings', 'clear-data', 'delete']

export default function DangerZone({ onSettingsReset, active = true }) {
  const [confirmAction, setConfirmAction] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState('success')

  const instanceSlug = getInstanceSlug() || ''
  useUrlSectionScroll(SECTIONS, { prefix: 'danger-', active })

  const showStatus = (text, type = 'success') => {
    setMessage(text)
    setMessageType(type)
    setTimeout(() => setMessage(null), 5000)
  }

  const runConfirmedAction = async () => {
    if (!confirmAction || !instanceSlug) return
    setBusy(true)
    try {
      if (confirmAction === 'reset-settings') {
        await axios.post('/api/admin/reset-settings', { confirmSlug: instanceSlug })
        onSettingsReset?.()
        showStatus('Settings restored to defaults.')
      } else if (confirmAction === 'reset-all-data') {
        await axios.post('/api/admin/reset-all-data', { confirmSlug: instanceSlug })
        showStatus('Guest data has been cleared.')
      } else if (confirmAction === 'delete-instance') {
        await deleteOwnedInstance(instanceSlug, instanceSlug)
        if (import.meta.env.VITE_DEMO_MODE === 'true') window.location.replace(import.meta.env.BASE_URL)
        else window.location.href = getDashboardUrl()
        return
      }
      setConfirmAction(null)
    } catch (e) {
      showStatus(e.response?.data?.error || 'Action failed.', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel-enter w-full max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl font-semibold text-foreground">Danger zone</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Destructive actions for this queue. These cannot be undone.
        </p>
      </div>

      {message ? (
        <p
          className={`rounded-lg border px-4 py-3 text-sm ${
            messageType === 'error'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-primary/30 bg-primary/10 text-foreground'
          }`}
          role={messageType === 'error' ? 'alert' : 'status'}
        >
          {message}
        </p>
      ) : null}

      <>
          <section id="danger-reset-settings" className="scroll-mt-4 rounded-xl border border-destructive/40 bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <h3 className="font-medium text-foreground">Reset settings to defaults</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Restore cooldowns, guest rules, voting, and other configuration to factory defaults.
                  Guest devices, bans, and Spotify connection are not touched.
                </p>
              </div>
              <Button
                variant="destructive"
                className="shrink-0 self-end sm:self-center"
                disabled={!instanceSlug}
                onClick={() => setConfirmAction('reset-settings')}
              >
                Reset settings
              </Button>
            </div>
          </section>

          <section id="danger-clear-data" className="scroll-mt-4 rounded-xl border border-destructive/40 bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <h3 className="font-medium text-foreground">Clear guest data</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  Permanently delete devices, cooldowns, statistics, banned tracks, votes, and
                  pending or prequeue items. Settings and Spotify stay as they are.
                </p>
              </div>
              <Button
                variant="destructive"
                className="shrink-0 self-end sm:self-center"
                disabled={!instanceSlug}
                onClick={() => setConfirmAction('reset-all-data')}
              >
                Clear guest data
              </Button>
            </div>
          </section>
      </>

      <section id="danger-delete" className="scroll-mt-4 rounded-xl border border-destructive bg-destructive/5 p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h3 className="font-medium text-destructive">Delete this queue</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Permanently remove this queue, its settings, guest data, and Spotify connection for this
              room. Type the queue slug to confirm.
            </p>
          </div>
          <Button
            variant="destructive"
            className="shrink-0 self-end sm:self-center"
            disabled={!instanceSlug}
            onClick={() => setConfirmAction('delete-instance-warn')}
          >
            Delete queue
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={confirmAction === 'reset-settings'}
        title="Reset settings to defaults?"
        body="Restore cooldowns, guest rules, voting, and other configuration to factory defaults. Guest devices, bans, and Spotify connection are not touched."
        confirmLabel="Reset settings"
        danger
        busy={busy}
        confirmText={instanceSlug}
        onConfirm={runConfirmedAction}
        onClose={() => !busy && setConfirmAction(null)}
      />
      <ConfirmDialog
        open={confirmAction === 'reset-all-data'}
        title="Clear all guest data?"
        body="Permanently delete devices, cooldowns, statistics, banned tracks, votes, and pending/prequeue items. Settings and Spotify stay as they are."
        confirmLabel="Clear guest data"
        danger
        busy={busy}
        confirmText={instanceSlug}
        onConfirm={runConfirmedAction}
        onClose={() => !busy && setConfirmAction(null)}
      />
      <ConfirmDialog
        open={confirmAction === 'delete-instance-warn'}
        title="Delete this queue?"
        body="This is a destructive action. Deleting this queue is irreversible. Guest data, settings, and the Spotify connection for this room cannot be recovered."
        confirmLabel="Continue"
        danger
        onConfirm={() => setConfirmAction('delete-instance')}
        onClose={() => setConfirmAction(null)}
      />
      <ConfirmDialog
        open={confirmAction === 'delete-instance'}
        title="Type the queue slug to delete"
        body={import.meta.env.VITE_DEMO_MODE === 'true'
          ? 'In the demo this resets the sample queue to its starting state.'
          : 'This permanently removes the queue and all of its data. You will return to the dashboard.'}
        confirmLabel="Delete queue"
        danger
        busy={busy}
        confirmText={instanceSlug}
        onConfirm={runConfirmedAction}
        onClose={() => !busy && setConfirmAction(null)}
      />
    </div>
  )
}
