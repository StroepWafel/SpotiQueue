/** Scroll container for admin panel content (`App.jsx` main). */
let mainEl = null

export function registerAdminMainScroll(el) {
  mainEl = el || null
}

export function scrollAdminMainToTop() {
  if (!mainEl) return
  mainEl.scrollTop = 0
  mainEl.scrollLeft = 0
}
