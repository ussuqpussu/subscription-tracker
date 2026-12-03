/**
 * Анимации переходов и жесты.
 * - Открытые окна пишутся в историю браузера: системный «Назад» на Android
 *   и свайп назад на iPhone закрывают окно, а не всё приложение.
 * - Строки списка плавно переезжают после «Оплачено» и удаления.
 * - При «Уменьшении движения» в настройках системы всё происходит мгновенно.
 */
import { useEffect, useRef } from 'react'

export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
/** Приложение с экрана «Домой» на iPhone: у него свой системный свайп назад со своей анимацией. */
export const iosStandalone = () => (navigator as Navigator & { standalone?: boolean }).standalone === true

/* ---------- история ---------- */

let seq = 0
/** Наши собственные шаги назад, которые ещё не дошли: новую запись добавляем только после них. */
let pendingBacks = 0
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { if (pendingBacks > 0) pendingBacks-- })
const goBack = () => { pendingBacks++; history.back() }
const layerOf = (s: unknown) => (typeof s === 'object' && s && 'layer' in s ? Number((s as { layer: number }).layer) : 0)

/**
 * Пока active, слой занимает запись в истории. «Назад» (кнопка Android, свайп iOS) вызывает close(true).
 * Закрытие из интерфейса убирает запись само.
 */
export function useHistoryLayer(active: boolean, close: (fromHistory: boolean) => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!active) return
    const id = ++seq
    let pushed = false
    let popped = false
    // Запись добавляется на следующем тике: в режиме разработки React монтирует эффект дважды.
    let t = 0
    const push = () => {
      if (pendingBacks > 0) { t = window.setTimeout(push, 30); return }
      history.pushState({ ...(history.state ?? {}), layer: id }, '')
      pushed = true
    }
    t = window.setTimeout(push)
    const onPop = () => {
      if (pushed && layerOf(history.state) < id && !popped) {
        popped = true
        closeRef.current(true)
      }
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('popstate', onPop)
      if (pushed && !popped && layerOf(history.state) === id) goBack()
    }
  }, [active])
}

/* ---------- перестановка строк ---------- */

let snap: { at: number; pos: Map<string, number> } | null = null
/** Запоминает положение строк перед изменением списка (выполнение, перенос). */
export function captureRows() {
  if (reduced()) return
  const pos = new Map<string, number>()
  document.querySelectorAll<HTMLElement>('main [data-key]').forEach((el) => pos.set(el.dataset.key!, el.getBoundingClientRect().top))
  snap = { at: Date.now(), pos }
}
/** После обновления: строки плавно переезжают на новые места, новые проявляются. */
export function playRows() {
  const s = snap
  if (!s || Date.now() - s.at > 1500) return
  snap = null
  document.querySelectorAll<HTMLElement>('main [data-key]').forEach((el) => {
    const was = s.pos.get(el.dataset.key!)
    const now = el.getBoundingClientRect().top
    if (was === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250 })
    else if (Math.abs(was - now) > 1) el.animate([{ transform: `translateY(${was - now}px)` }, { transform: 'none' }], { duration: 320, easing: EASE })
  })
}
