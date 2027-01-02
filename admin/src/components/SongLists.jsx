import { useState, useEffect, useCallback } from 'react'
import { Button } from './ui/button'
import SongListPanel from './SongListPanel'
import SongRequests from './SongRequests'
import PendingCountBadge from '@/lib/PendingCountBadge'
import useAdminPendingCounts from '@/lib/useAdminPendingCounts'
import { scrollAdminMainToTop } from '@/lib/adminMainScroll'
import useUrlSection from '@/lib/useUrlSection'

const SUBTABS = [
  { id: 'whitelist', label: 'Whitelisted' },
  { id: 'blacklist', label: 'Blacklisted' },
  { id: 'requests', label: 'Guest requests' }
]
const SUBTAB_IDS = SUBTABS.map((tab) => tab.id)

export default function SongLists({ active = true }) {
  const [sub, setSub] = useUrlSection(SUBTAB_IDS, 'whitelist', active)
  const { counts: pendingCounts } = useAdminPendingCounts(active)
  const [refreshKey, setRefreshKey] = useState(0)

  const handleRequestResolved = useCallback(() => {
    setRefreshKey((k) => k + 1)
  }, [])

  useEffect(() => {
    if (!active) return
    scrollAdminMainToTop()
  }, [active, sub])

  const selectSub = (id) => {
    if (id === sub) return
    setSub(id)
  }

  return (
    <div className="w-full space-y-5">
      <div className="flex flex-wrap gap-2">
        {SUBTABS.map((tab) => {
          const showReqBadge = tab.id === 'requests' && pendingCounts.guest_song_requests > 0 && sub !== 'requests'
          return (
            <Button
              key={tab.id}
              size="sm"
              variant={sub === tab.id ? 'default' : 'outline'}
              onClick={() => selectSub(tab.id)}
              aria-pressed={sub === tab.id}
              className="min-h-[44px] px-4 touch-manipulation"
            >
              <span className="inline-flex items-center gap-2">
                {showReqBadge ? (
                  <PendingCountBadge
                    count={pendingCounts.guest_song_requests}
                    aria-label={`${pendingCounts.guest_song_requests} pending guest requests`}
                  />
                ) : null}
                <span>{tab.label}</span>
              </span>
            </Button>
          )
        })}
      </div>

      <div
        className={sub === 'whitelist' ? undefined : 'hidden'}
        hidden={sub !== 'whitelist'}
      >
        <SongListPanel
          key={`allow-${refreshKey}`}
          mode="allow"
          active={active && sub === 'whitelist'}
          layoutResetKey={sub}
        />
      </div>
      <div
        className={sub === 'blacklist' ? undefined : 'hidden'}
        hidden={sub !== 'blacklist'}
      >
        <SongListPanel
          key={`deny-${refreshKey}`}
          mode="deny"
          active={active && sub === 'blacklist'}
          layoutResetKey={sub}
        />
      </div>
      {active && sub === 'requests' ? (
        <div>
          <SongRequests onResolved={handleRequestResolved} />
        </div>
      ) : null}
    </div>
  )
}
