import { useEffect, useState } from 'react'
import axios from '@/lib/api'
import { Shield } from 'lucide-react'

export default function HostAdminChip() {
  const [adminUrl, setAdminUrl] = useState(null)

  useEffect(() => {
    axios.get('/api/guest/host-access')
      .then((res) => {
        if (res.data?.is_host && res.data.admin_url) setAdminUrl(res.data.admin_url)
      })
      .catch(() => {})
  }, [])

  if (!adminUrl) return null

  return (
    <a
      href={adminUrl}
      className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-1.5 rounded-full border bg-background/95 px-3 py-2 text-xs font-medium shadow-md hover:bg-accent pb-[max(0.5rem,env(safe-area-inset-bottom))] pr-[max(0.75rem,env(safe-area-inset-right))]"
    >
      <Shield className="h-3.5 w-3.5" />
      Admin
    </a>
  )
}