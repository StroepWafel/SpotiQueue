import { useState, useEffect, useRef, useMemo } from 'react'
import axios, { queueHref } from '@/lib/api'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { cn } from '@/lib/utils'
import { useGuestQueue } from '@/context/GuestQueueContext'
import { useGuestPublicConfig } from '@/context/GuestPublicConfigContext'
import {
  normalizeSpotifySearchQuery,
  showClearSpotifySearchResults,
  shouldSkipDuplicateSpotifySearch
} from '@shared/spotifySearchUi.js'

const NO_ACTIVE_DEVICE_GUEST =
  'Nothing is playing on Spotify right now. Ask the host to start playback on a phone, computer, or speaker, then try again. Your queue slot was not used.'
const NO_ACTIVE_DEVICE_OWNER =
  'Spotify has no active device. Open Spotify and play something on a phone, computer, or speaker, then try again. Your queue slot was not used.'

function guestFriendlyError(apiError, fallback, code, { isOwner = false } = {}) {
  const noDeviceCopy = isOwner ? NO_ACTIVE_DEVICE_OWNER : NO_ACTIVE_DEVICE_GUEST
  if (code === 'no_active_device') {
    return noDeviceCopy
  }
  if (code === 'guest_not_allowlisted') {
    return apiError || 'This queue is invite-only. Ask the host to allow your device.'
  }
  if (code === 'guest_platform_account_required') {
    return apiError || 'Sign in with your SpotiQueue account to use this invite-only queue.'
  }
  if (!apiError || typeof apiError !== 'string') return fallback
  const lower = apiError.toLowerCase()
  if (
    lower.includes('spotify credentials not configured') ||
    lower.includes('invalid spotify credentials') ||
    (lower.includes('spotify') && (lower.includes('not configured') || lower.includes('not connected')))
  ) {
    return "Host hasn't connected Spotify yet."
  }
  if (
    (lower.includes('no active') && lower.includes('device')) ||
    lower.includes('nothing is playing on spotify')
  ) {
    return noDeviceCopy
  }
  return apiError
}

const DEFAULT_PUBLIC_CONFIG = {
  search_ui_enabled: true,
  url_input_enabled: true,
  queueing_enabled: true,
  prequeue_enabled: false,
  admin_panel_url: '',
  rate_limit_redirect_to_admin: false,
  rate_limit_custom_message_enabled: false,
  rate_limit_custom_message: '',
  song_requests_enabled: false
}

function QueueForm({ isOwner = false, adminHref = '', songListNotice = null }) {
  const { addTrack, removePendingAdd } = useGuestQueue()
  const { publicConfig, refreshPublicConfig } = useGuestPublicConfig()
  const config = useMemo(
    () => ({ ...DEFAULT_PUBLIC_CONFIG, ...(publicConfig || {}) }),
    [publicConfig]
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [lastSearchedQuery, setLastSearchedQuery] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [isSearching, setIsSearching] = useState(false)
  const [isQueueing, setIsQueueing] = useState(false)
  const [message, setMessage] = useState(null)
  const [messageType, setMessageType] = useState(null)
  const [rateLimitedAdminUrl, setRateLimitedAdminUrl] = useState('')
  const [inputMethod, setInputMethod] = useState('search')
  const [requestable, setRequestable] = useState(null)
  const [requestBusy, setRequestBusy] = useState(false)
  const searchSeqRef = useRef(0)
  const searchAbortRef = useRef(null)
  const handleQueueError = (error, latestConfig) => {
    const status = error.response?.status
    const apiError = error.response?.data?.error
    const apiCode = error.response?.data?.code
    const isRateLimited = status === 429

    if (isRateLimited) {
      const customMessageEnabled = !!latestConfig?.rate_limit_custom_message_enabled
      const customMessage = (latestConfig?.rate_limit_custom_message || '').trim()
      const fallbackMessage = guestFriendlyError(apiError, 'You are currently rate limited.', undefined, { isOwner })
      setMessage(customMessageEnabled && customMessage ? customMessage : fallbackMessage)
      setMessageType('error')

      if (latestConfig?.rate_limit_redirect_to_admin) {
        setRateLimitedAdminUrl((latestConfig.admin_panel_url || '').trim() || '/admin')
      } else {
        setRateLimitedAdminUrl('')
      }
      return
    }

    setRateLimitedAdminUrl('')
    setMessage(guestFriendlyError(apiError, 'Failed to queue track', apiCode, { isOwner }))
    setMessageType('error')
  }

  const clearSearchResults = () => {
    if (searchAbortRef.current) {
      searchAbortRef.current.abort()
      searchAbortRef.current = null
    }
    searchSeqRef.current += 1
    setIsSearching(false)
    setSearchResults([])
    setLastSearchedQuery('')
    setMessage(null)
    setRequestable(null)
  }

  const onSearchFormSubmit = (e) => {
    e.preventDefault()
    handleSearch(e)
  }

  const handleSearch = async (e) => {
    e.preventDefault()
    const q = normalizeSpotifySearchQuery(searchQuery)
    if (!q) return
    if (shouldSkipDuplicateSpotifySearch(searchQuery, lastSearchedQuery, searchResults.length, isSearching)) {
      return
    }

    if (searchAbortRef.current) {
      searchAbortRef.current.abort()
    }
    const controller = new AbortController()
    searchAbortRef.current = controller
    const seq = ++searchSeqRef.current

    setIsSearching(true)
    setMessage(null)
    setRequestable(null)

    try {
      const response = await axios.post(
        '/api/queue/search',
        { query: searchQuery },
        { signal: controller.signal }
      )
      if (seq !== searchSeqRef.current) return
      const tracks = Array.isArray(response.data.tracks) ? response.data.tracks : []
      setSearchResults(tracks)
      setLastSearchedQuery(q)
      if (tracks.length === 0) {
        setMessage('No tracks found. Try a different search or paste a Spotify link instead.')
        setMessageType('error')
      }
    } catch (error) {
      if (error.code === 'ERR_CANCELED' || error.name === 'CanceledError') return
      if (seq !== searchSeqRef.current) return
      setMessage(guestFriendlyError(error.response?.data?.error, 'Failed to search tracks'))
      setMessageType('error')
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false)
        if (searchAbortRef.current === controller) searchAbortRef.current = null
      }
    }
  }

  const handleQueueResponse = (response, prequeueEnabled) => {
    setMessage(response.data.message || (prequeueEnabled ? 'Track submitted for approval!' : 'Track queued successfully!'))
    setMessageType('success')
    setRateLimitedAdminUrl('')
    setSearchResults([])
    setSearchQuery('')
    setLastSearchedQuery('')
    setRequestable(null)
  }

  const handleQueueTrack = async (track) => {
    setIsQueueing(true)
    setMessage(null)
    let latestConfig = config
    let clientId = null

    try {
      const fresh = await refreshPublicConfig()
      latestConfig = fresh ? { ...DEFAULT_PUBLIC_CONFIG, ...fresh } : config
      const prequeueEnabled = !!latestConfig.prequeue_enabled

      const { response, clientId: optimisticId } = await addTrack({
        track,
        trackId: track.id,
        prequeueEnabled
      })
      clientId = optimisticId
      handleQueueResponse(response, prequeueEnabled)
    } catch (error) {
      if (clientId) removePendingAdd(clientId)
      if (error.response?.data?.code === 'not_whitelisted' && latestConfig.song_requests_enabled) {
        setRequestable(track)
      }
      handleQueueError(error, latestConfig)
    } finally {
      setIsQueueing(false)
    }
  }

  const handleRequestSong = async () => {
    if (!requestable) return
    setRequestBusy(true)
    setMessage(null)
    try {
      const { data } = await axios.post('/api/songs/requests', { track_id: requestable.id })
      setMessage(data.message || 'Song request sent!')
      setMessageType('success')
      setRequestable(null)
    } catch (error) {
      setMessage(error.response?.data?.error || 'Failed to request song.')
      setMessageType('error')
    } finally {
      setRequestBusy(false)
    }
  }

  const handleQueueUrl = async (e) => {
    e.preventDefault()
    if (!urlInput.trim()) return

    setIsQueueing(true)
    setMessage(null)
    let latestConfig = config
    let clientId = null

    try {
      const fresh = await refreshPublicConfig()
      latestConfig = fresh ? { ...DEFAULT_PUBLIC_CONFIG, ...fresh } : config
      const prequeueEnabled = !!latestConfig.prequeue_enabled

      const { response, clientId: optimisticId } = await addTrack({
        trackUrl: urlInput,
        prequeueEnabled
      })
      clientId = optimisticId
      handleQueueResponse(response, prequeueEnabled)
      setUrlInput('')
    } catch (error) {
      if (clientId) removePendingAdd(clientId)
      handleQueueError(error, latestConfig)
    } finally {
      setIsQueueing(false)
    }
  }

  const inputsDisabled = isSearching || isQueueing
  const showClearSearchResults = showClearSpotifySearchResults(
    searchQuery,
    lastSearchedQuery,
    searchResults.length
  )

  return (
    <div className="space-y-4 rounded-xl border border-border bg-card/40 p-4 sm:p-5">
        {message && (
          <div className={cn(
            'mb-4 rounded-lg p-3 text-sm',
            messageType === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary'
          )}>
            {message}
            {rateLimitedAdminUrl && isOwner && (
              <div className="mt-3">
                <Button
                  size="sm"
                  variant="outline"
                  className="min-h-[40px]"
                  onClick={() => { window.location.href = rateLimitedAdminUrl || adminHref }}
                >
                  Go to Admin
                </Button>
              </div>
            )}
            {rateLimitedAdminUrl && !isOwner && (
              <p className="mt-2 text-xs opacity-80">Wait a moment, then try again.</p>
            )}
            {requestable && messageType === 'error' && (
              <div className="mt-3">
                <Button
                  size="sm"
                  disabled={requestBusy}
                  onClick={handleRequestSong}
                  className="min-h-[40px]"
                >
                  {requestBusy ? 'Sending...' : 'Request this song'}
                </Button>
              </div>
            )}
          </div>
        )}

        <div className="flex gap-2 mb-4 flex-wrap">
          {config.search_ui_enabled !== false && (
            <Button
              variant={inputMethod === 'search' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setInputMethod('search')}
              aria-pressed={inputMethod === 'search'}
              className="min-h-[44px] px-4 touch-manipulation"
            >
              Search
            </Button>
          )}
          {config.url_input_enabled !== false && (
            <Button
              variant={inputMethod === 'url' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setInputMethod('url')}
              aria-pressed={inputMethod === 'url'}
              className="min-h-[44px] px-4 touch-manipulation"
            >
              Paste URL
            </Button>
          )}
        </div>

        {songListNotice && (
          <p className="mb-4 text-sm text-muted-foreground">
            {songListNotice.whitelistVisible && songListNotice.blacklistVisible
              ? 'This queue shares its whitelist and banned songs lists. '
              : songListNotice.whitelistVisible
                ? 'This queue shares its whitelist. '
                : 'This queue shares its banned songs list. '}
            <a
              href={queueHref('songs')}
              className="font-medium text-primary hover:underline"
            >
              View songs
            </a>
          </p>
        )}

        {config.search_ui_enabled === false && config.url_input_enabled === false && (
          <p className="mb-4 text-sm text-muted-foreground">
            Song requests are temporarily unavailable. Both search and URL add are turned off for this queue.
          </p>
        )}

        {inputMethod === 'search' && (
          <div className="space-y-4">
            <form onSubmit={onSearchFormSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search for a song..."
                aria-label="Search for a song"
                disabled={inputsDisabled}
                className="h-11 w-full text-base sm:h-9 sm:min-w-0 sm:flex-1 sm:text-sm"
                autoComplete="off"
              />
              <Button
                type={showClearSearchResults ? 'button' : 'submit'}
                variant={showClearSearchResults ? 'outline' : 'default'}
                disabled={
                  showClearSearchResults
                    ? inputsDisabled
                    : inputsDisabled || !searchQuery.trim()
                }
                className="h-11 shrink-0 touch-manipulation sm:h-9"
                onClick={(e) => {
                  if (!showClearSearchResults) return
                  e.preventDefault()
                  e.stopPropagation()
                  clearSearchResults()
                }}
              >
                {isSearching ? 'Searching...' : showClearSearchResults ? 'Clear results' : 'Search'}
              </Button>
            </form>

            {searchResults.length > 0 && (
              <div className="space-y-2">
                {searchResults.map((track) => (
                  <div
                    key={track.id}
                    className="flex items-center gap-3 p-3 rounded-lg border hover:bg-accent/50 active:bg-accent/70 cursor-pointer transition-colors touch-manipulation"
                    onClick={() => !inputsDisabled && handleQueueTrack(track)}
                  >
                    {track.album_art && (
                      <img src={track.album_art} alt={track.album} className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg object-cover shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="font-medium truncate flex items-center gap-2">
                        {track.name}
                        {track.explicit && <span className="text-xs px-1.5 py-0.5 rounded bg-muted">E</span>}
                      </div>
                      <div className="text-sm text-muted-foreground truncate">{track.artists}</div>
                    </div>
                    <Button size="sm" onClick={(e) => { e.stopPropagation(); handleQueueTrack(track) }} disabled={inputsDisabled} className="min-h-[40px] min-w-[64px] touch-manipulation shrink-0">
                      Queue
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {inputMethod === 'url' && (
          <form onSubmit={handleQueueUrl} className="space-y-4">
            <Input
              type="url"
              inputMode="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Paste Spotify track URL"
              aria-label="Spotify track URL"
              disabled={inputsDisabled}
              className="min-h-[44px] text-base sm:text-sm"
            />
            <div className="text-xs text-muted-foreground space-y-1">
              <div>Examples:</div>
              <code className="block break-all">https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC</code>
              <code className="block break-all">spotify:track:4uLU6hMCjMI75M1A2tKUQC</code>
            </div>
            <Button type="submit" disabled={inputsDisabled || !urlInput.trim()} className="w-full min-h-[44px] touch-manipulation">
              {isQueueing ? 'Queueing...' : 'Queue Track'}
            </Button>
          </form>
        )}
    </div>
  )
}

export default QueueForm
