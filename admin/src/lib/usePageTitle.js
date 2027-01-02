import { useEffect } from 'react'

/** Sets `{page} | SpotiQueue` (or just `SpotiQueue`). */
export default function usePageTitle(page) {
  useEffect(() => {
    const prev = document.title
    document.title = page ? `${page} | SpotiQueue` : 'SpotiQueue'
    return () => {
      document.title = prev
    }
  }, [page])
}
