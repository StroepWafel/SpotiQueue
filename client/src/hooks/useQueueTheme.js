import { useEffect, useState } from 'react'
import axios from '@/lib/api'

export function useQueueTheme() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    axios.get('/api/config/public')
      .then((res) => {
        const d = res.data
        const isDark = document.documentElement.classList.contains('dark')
        const vars = isDark ? d.queue_theme_dark : d.queue_theme_light
        if (vars) {
          Object.entries(vars).forEach(([key, value]) => {
            document.documentElement.style.setProperty(key, value)
          })
        }
      })
      .catch(() => {})
      .finally(() => setReady(true))
  }, [])

  return ready
}