import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import type { Subscription } from '../types'
import { buildPushReminders, type ReminderSettings } from './pushReminders'

type NativeState = 'on' | 'off' | 'denied'

/** Мост версии для Windows (electron/preload.cjs). */
interface DesktopBridge {
  schedule(list: { at: number; title: string; body: string }[]): Promise<void>
  getAutostart(): Promise<boolean>
  setAutostart(enabled: boolean): Promise<boolean>
}
declare global {
  interface Window { desktop?: DesktopBridge }
}
const desktop = (): DesktopBridge | undefined => (typeof window === 'undefined' ? undefined : window.desktop?.schedule ? window.desktop : undefined)
const DESKTOP_KEY = 'desktopNotifications'

/** Установленная программа: .apk (Capacitor) или .exe (Electron). Веб-пуши там не работают. */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform() || Boolean(desktop())
}

const NOTIFICATION_SOURCE = 'subscription-tracker'

function notificationId(tag: string): number {
  // Стабильный положительный 31-битный ID: повторная синхронизация заменяет то же напоминание.
  let hash = 2166136261
  for (let index = 0; index < tag.length; index += 1) {
    hash ^= tag.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 1) || 1
}

export async function getNativeNotificationState(): Promise<NativeState> {
  if (desktop()) return localStorage.getItem(DESKTOP_KEY) === 'on' ? 'on' : 'off'
  if (!Capacitor.isNativePlatform()) return 'off'
  const { display } = await LocalNotifications.checkPermissions()
  if (display === 'denied') return 'denied'
  if (display !== 'granted') return 'off'
  if (Capacitor.getPlatform() === 'android') {
    const exact = await LocalNotifications.checkExactNotificationSetting()
    if (exact.exact_alarm !== 'granted') return 'off'
  }
  return 'on'
}

async function ensureExactAlarmPermission(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true
  let status = await LocalNotifications.checkExactNotificationSetting()
  if (status.exact_alarm === 'granted') return true
  // Android 12+ opens the system "Alarms & reminders" access screen.
  await LocalNotifications.changeExactNotificationSetting()
  status = await LocalNotifications.checkExactNotificationSetting()
  return status.exact_alarm === 'granted'
}

async function ensurePermission(): Promise<NativeState> {
  let { display } = await LocalNotifications.checkPermissions()
  if (display === 'prompt' || display === 'prompt-with-rationale') {
    const requested = await LocalNotifications.requestPermissions()
    display = requested.display
  }
  if (display === 'denied') return 'denied'
  return display === 'granted' ? 'on' : 'off'
}

async function cancelManagedNotifications(): Promise<void> {
  const { notifications } = await LocalNotifications.getPending()
  const managed = notifications.filter((notification) => notification.extra?.source === NOTIFICATION_SOURCE)
  if (managed.length > 0) {
    await LocalNotifications.cancel({ notifications: managed.map(({ id }) => ({ id })) })
  }
}

export async function syncNativeNotifications(
  subscriptions: readonly Subscription[],
  now: Date,
  settings: ReminderSettings,
): Promise<void> {
  const bridge = desktop()
  if (bridge) {
    if (localStorage.getItem(DESKTOP_KEY) !== 'on') return
    await bridge.schedule(buildPushReminders(subscriptions, now, settings).map(({ at, title, body }) => ({ at, title, body })))
    return
  }
  if (!Capacitor.isNativePlatform()) return
  const state = await getNativeNotificationState()
  if (state !== 'on') return

  const reminders = buildPushReminders(subscriptions, now, settings)
  const pending = await LocalNotifications.getPending()
  const managed = pending.notifications.filter((notification) => notification.extra?.source === NOTIFICATION_SOURCE)

  // Несколько подписок с одним временем объединяем: Android ограничивает частоту
  // exact-alarms в режиме Doze, поэтому один общий сигнал надёжнее пачки одновременных.
  const groups = new Map<number, typeof reminders>()
  for (const reminder of reminders) {
    const group = groups.get(reminder.at) ?? []
    group.push(reminder)
    groups.set(reminder.at, group)
  }

  const scheduled = [...groups.entries()].map(([at, items]) => {
    const title = items.length === 1 ? items[0].title : `Напоминания о подписках · ${items.length}`
    const lines = items.slice(0, 4).map((item) => `${item.title}: ${item.body}`)
    if (items.length > 4) lines.push(`И ещё ${items.length - 4}`)
    const tag = items.map((item) => item.tag).sort().join('|')
    return {
      id: notificationId(tag),
      title,
      body: lines.join(' · ').slice(0, 500),
      schedule: { at: new Date(at), allowWhileIdle: true },
      extra: { source: NOTIFICATION_SOURCE, tag },
    }
  })

  // Сначала успешно ставим новое расписание и только затем удаляем устаревшие сигналы.
  // Если Android отклонит schedule(), старые напоминания останутся на месте.
  if (scheduled.length > 0) await LocalNotifications.schedule({ notifications: scheduled })
  const keep = new Set(scheduled.map(({ id }) => id))
  const obsolete = managed.filter(({ id }) => !keep.has(id))
  if (obsolete.length > 0) {
    await LocalNotifications.cancel({ notifications: obsolete.map(({ id }) => ({ id })) })
  }
}

export async function enableNativeNotifications(
  subscriptions: readonly Subscription[],
  now: Date,
  settings: ReminderSettings,
): Promise<NativeState> {
  if (desktop()) {
    localStorage.setItem(DESKTOP_KEY, 'on')
    await syncNativeNotifications(subscriptions, now, settings)
    return 'on'
  }
  if (!Capacitor.isNativePlatform()) return 'off'
  const state = await ensurePermission()
  if (state !== 'on') return state
  const exactAlarmGranted = await ensureExactAlarmPermission()
  if (!exactAlarmGranted) {
    throw new Error('Для своевременных напоминаний разрешите «Будильники и напоминания» для приложения «Подписки» в настройках Android, затем включите уведомления ещё раз.')
  }
  await syncNativeNotifications(subscriptions, now, settings)
  return 'on'
}

export async function disableNativeNotifications(): Promise<NativeState> {
  const bridge = desktop()
  if (bridge) {
    localStorage.setItem(DESKTOP_KEY, 'off')
    await bridge.schedule([])
  }
  if (Capacitor.isNativePlatform()) await cancelManagedNotifications()
  return 'off'
}

export async function sendNativeTestNotification(): Promise<void> {
  const bridge = desktop()
  if (bridge) {
    // Тест заменяет расписание на 10 секунд, потом приложение пересинхронизирует его при следующем изменении или запуске.
    await bridge.schedule([{ at: Date.now() + 1500, title: 'Подписки', body: 'Уведомления работают.' }])
    return
  }
  if (!Capacitor.isNativePlatform()) throw new Error('Нативные уведомления доступны только в приложении.')
  const state = await ensurePermission()
  if (state !== 'on') throw new Error('Разрешите системные уведомления в настройках Android.')
  const exactAlarmGranted = await ensureExactAlarmPermission()
  if (!exactAlarmGranted) throw new Error('Разрешите «Будильники и напоминания» в настройках Android.')
  await LocalNotifications.schedule({
    notifications: [{
      id: 2147483000,
      title: 'Подписки',
      body: 'Системные уведомления работают.',
      schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true },
      extra: { source: NOTIFICATION_SOURCE, tag: 'test' },
    }],
  })
}
