import { useEffect, useState } from 'react'
import axios from '@/lib/api'

/** Admin URL when the signed-in visitor hosts this queue, otherwise null. */
export function useHostAdminUrl() {
  const [adminUrl, setAdminUrl] = useState(null)

  useEffect(() => {
    axios.get('/api/guest/host-access')
      .then((res) => {
        if (res.data?.is_host && res.data.admin_url) setAdminUrl(res.data.admin_url)
      })
      .catch(() => {})
  }, [])

  return adminUrl
}
