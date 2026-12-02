import { useSyncExternalStore } from 'react'

/** Широкое окно (ПК): боковая панель вместо нижней, контент в две колонки. */
const QUERY = '(min-width: 900px)'

function subscribe(cb: () => void) {
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
}
