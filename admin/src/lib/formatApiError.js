/**
 * Turn axios/API failures into user-facing message + optional fix hint.
 * @returns {{ message: string, hint: string | null }}
 */
export function formatApiError(err, { fallback = 'Something went wrong. Try again.' } = {}) {
  const status = err?.response?.status
  const data = err?.response?.data || {}
  const serverError = typeof data.error === 'string' ? data.error.trim() : ''
  const code = data.code || null

  if (!err?.response) {
    const offline =
      typeof navigator !== 'undefined' && navigator.onLine === false
    return {
      message: offline
        ? 'You appear to be offline.'
        : 'Could not reach SpotiQueue. The app may be updating or your connection dropped.',
      hint: offline
        ? 'Check your internet connection, then refresh this page.'
        : 'Wait a minute and refresh. If this keeps happening, open /maintenance.html or try again later.'
    }
  }

  if (status === 502) {
    return {
      message: 'SpotiQueue is not responding right now.',
      hint: 'The app may be updating. Wait a minute and refresh this page.'
    }
  }

  if (status === 503 && (data.maintenance || code === 'maintenance')) {
    return {
      message: 'SpotiQueue is updating.',
      hint: 'Please try again in a couple of minutes. This should not take long.'
    }
  }

  if (status === 401) {
    return {
      message: serverError || 'Your session expired.',
      hint: 'Log in again from the dashboard, then reopen this queue admin page.'
    }
  }

  if (status === 403) {
    return {
      message: serverError || 'You do not have access to this queue.',
      hint: 'Make sure you are signed into the account that owns this queue.'
    }
  }

  if (status === 404) {
    return {
      message: serverError || 'This queue was not found.',
      hint: 'Check the URL slug or open the queue from your dashboard.'
    }
  }

  if (serverError) {
    const hint = hintForKnownMessage(serverError, code)
    return { message: serverError, hint }
  }

  if (status >= 500) {
    return {
      message: 'SpotiQueue hit a server error while loading this page.',
      hint: 'Refresh in a moment. If it persists, check Spotify is connected under the Spotify tab.'
    }
  }

  return { message: fallback, hint: null }
}

function hintForKnownMessage(message, code) {
  const lower = message.toLowerCase()

  if (code === 'no_active_device' || (lower.includes('nothing is playing') && lower.includes('spotify'))) {
    return 'Open Spotify on a phone, computer, or speaker and start playback, then refresh the live queue.'
  }

  if (lower.includes('authenticate with spotify') || lower.includes('spotify token') || lower.includes('refresh token')) {
    return 'Open the Spotify tab and reconnect this queue, then return here.'
  }

  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Spotify is rate limiting requests. Wait 30 seconds and refresh.'
  }

  if (lower.includes('failed to load queue')) {
    return 'Refresh this tab. If it keeps failing, reconnect Spotify and confirm the queue slug is correct.'
  }

  return null
}

/** Live queue load failures. */
export function formatLiveQueueError(err) {
  return formatApiError(err, { fallback: 'Could not load the live queue.' })
}
