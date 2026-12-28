import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import styles from './App.module.css'
import { captureRows, playRows, reduced } from './utils/motion'
import { AppearanceSheet } from './components/AppearanceSheet'
import { BackupReminder } from './components/BackupReminder'
import { BottomBar, type AppTab } from './components/BottomBar'
import { CalendarView } from './components/CalendarView'
import { ConfirmSheet, type ConfirmRequest } from './components/ConfirmSheet'
import { EmptyState } from './components/EmptyState'
import { FiltersSheet } from './components/FiltersSheet'
import { HomeHeader } from './components/HomeHeader'
import {
  AppearanceIcon,
  BellIcon,
  ArrowDownDocIcon,
  ArrowUpDocIcon,
  CalendarPlusIcon,
  CloudIcon,
  TrashIcon,
} from './components/icons'
import type { MenuItem } from './components/MoreMenu'
import { MoreView } from './components/MoreView'
import { NavBar } from './components/NavBar'
import { NextPayment } from './components/NextPayment'
import { NotificationsSheet, type PushMessage } from './components/NotificationsSheet'
import { SearchField } from './components/SearchField'
import { SpendHero } from './components/SpendHero'
import { StatsView } from './components/StatsView'
import { SyncSheet, type SyncMessage } from './components/SyncSheet'
import { SubscriptionForm, type SubscriptionValue } from './components/SubscriptionForm'
import { SubscriptionList } from './components/SubscriptionList'
import { SummaryBar } from './components/SummaryBar'
import { TabBar } from './components/TabBar'
import { Toast, type ToastMessage } from './components/Toast'
import { UpcomingStrip } from './components/UpcomingStrip'
import {
  ACCENT_KEY,
  DEFAULT_ACCENT,
  HIDE_AMOUNTS_KEY,
  LAST_BACKUP_KEY,
  REMINDER_SETTINGS_KEY,
  STORAGE_KEY,
  THEME_KEY,
  UI_STYLE_KEY,
  type AccentId,
  type ThemeMode,
  type UiStyle,
} from './constants'
import { useLocalStorage } from './hooks/useLocalStorage'
import { usePushSync } from './hooks/usePushSync'
import { useRates } from './hooks/useRates'
import { useSync } from './hooks/useSync'
import { useToday } from './hooks/useToday'
import { subscriptionsReducer, type SubscriptionsAction } from './state/subscriptionsReducer'
import type { Subscription } from './types'
import { backupFileName, createBackup, parseBackup } from './utils/backup'
import { getDueDate } from './utils/dateUtils'
import { shareOrDownload, type ShareFile } from './utils/fileShare'
import { formatDate, formatSubscriptionCount } from './utils/format'
import { createAllSubscriptionsIcs, createSubscriptionIcs, icsFileName } from './utils/icsUtils'
import { createId } from './utils/id'
import {
  applyAccent,
  applyTheme,
  applyUiStyle,
  parseAccentId,
  parseThemeMode,
  parseUiStyle,
  watchSystemTheme,
} from './utils/theme'
import {
  disablePush,
  enablePush,
  getPushState,
  isPushConfigured,
  PushError,
  sendTestPush,
  type PushState,
} from './utils/push'
import { isNativeApp, syncNativeNotifications, getNativeNotificationState, enableNativeNotifications, disableNativeNotifications, sendNativeTestNotification } from './utils/nativeNotifications'
import { DEFAULT_REMINDER_SETTINGS, normalizeReminderSettings } from './utils/pushReminders'
import { normalizeSubscriptions } from './utils/subscriptionSchema'
import { Sidebar } from './components/Sidebar'
import { useWide } from './hooks/useWide'
import { deleteVault, isSyncAvailable } from './utils/syncApi'
import {
  collectCategories,
  filterSubscriptions,
  countOverdue,
  isActive,
  markPaid,
  sortSubscriptions,
  type StatusFilter,
} from './utils/subscriptionUtils'

type EditorState = { mode: 'create' } | { mode: 'edit'; id: string } | null

const parseStoredSubscriptions = (raw: unknown) => normalizeSubscriptions(raw).items
const parseStoredFlag = (raw: unknown) => raw === true

/** Через столько без копии показываем напоминание, «Позже» откладывает на неделю. */
const BACKUP_REMINDER_MS = 30 * 24 * 60 * 60 * 1000
const BACKUP_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

const pushErrorText = (error: unknown) =>
  error instanceof PushError ? error.message : 'Не получилось. Попробуйте ещё раз.'

export default function App() {
  const [subscriptions, setSubscriptions] = useLocalStorage<Subscription[]>(
    STORAGE_KEY,
    [],
    parseStoredSubscriptions,
  )
  const dispatch = useCallback(
    (action: SubscriptionsAction) => setSubscriptions((state) => subscriptionsReducer(state, action)),
    [setSubscriptions],
  )
  const today = useToday()

  const [hideAmounts, setHideAmounts] = useLocalStorage(HIDE_AMOUNTS_KEY, false, parseStoredFlag)
  const [theme, setTheme] = useLocalStorage<ThemeMode>(THEME_KEY, 'auto', parseThemeMode)
  const [accent, setAccent] = useLocalStorage<AccentId>(ACCENT_KEY, DEFAULT_ACCENT, parseAccentId)
  const [uiStyle, setUiStyle] = useLocalStorage<UiStyle>(UI_STYLE_KEY, parseUiStyle(undefined), parseUiStyle)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [editor, setEditor] = useState<EditorState>(null)
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [tab, setTab] = useState<AppTab>('home')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState<SyncMessage | null>(null)
  const [lastBackupAt, setLastBackupAt] = useLocalStorage<number>(LAST_BACKUP_KEY, 0, (raw) =>
    typeof raw === 'number' ? raw : 0,
  )
  const [reminderSettings, setReminderSettings] = useLocalStorage(
    REMINDER_SETTINGS_KEY,
    DEFAULT_REMINDER_SETTINGS,
    normalizeReminderSettings,
  )
  const [pushState, setPushState] = useState<PushState>(isNativeApp() || isPushConfigured ? 'off' : 'unconfigured')
  const [pushBusy, setPushBusy] = useState(false)
  const [pushMessage, setPushMessage] = useState<PushMessage | null>(null)
  const restoreInputRef = useRef<HTMLInputElement>(null)

  // Оформление ставится до отрисовки, иначе первый кадр успевает мигнуть чужой темой.
  useLayoutEffect(() => applyTheme(theme), [theme])
  useLayoutEffect(() => applyAccent(accent), [accent])
  useLayoutEffect(() => applyUiStyle(uiStyle), [uiStyle])
  // В режиме «Авто» цвет строки состояния должен меняться вместе с системной темой.
  useEffect(() => (theme === 'auto' ? watchSystemTheme(() => applyTheme('auto')) : undefined), [theme])

  const categories = useMemo(() => collectCategories(subscriptions), [subscriptions])
  // Если категорию удалили или переименовали, фильтр по ней молча сбрасывается.
  const activeCategory = categoryFilter !== null && categories.includes(categoryFilter) ? categoryFilter : null
  const filtersActive = statusFilter !== 'all' || activeCategory !== null
  const visibleSubscriptions = useMemo(
    () =>
      sortSubscriptions(
        filterSubscriptions(subscriptions, { status: statusFilter, category: activeCategory, query: searchQuery }),
        today,
      ),
    [subscriptions, statusFilter, activeCategory, searchQuery, today],
  )

  // Курс нужен, только если есть активные подписки не в рублях.
  const rates = useRates(
    subscriptions.some((item) => isActive(item) && item.currency !== 'RUB'),
    today,
  )

  const showSyncError = useCallback((text: string) => setSyncMessage({ text, tone: 'error' }), [])
  const sync = useSync(subscriptions, setSubscriptions, today, showSyncError)

  // Копию просим раз в месяц и только пока синхронизация выключена.
  const needsBackup =
    subscriptions.length > 0 && sync.state === null && today.getTime() - lastBackupAt > BACKUP_REMINDER_MS

  const handleSyncConnect = (code: string) => {
    setSyncBusy(true)
    setSyncMessage(null)
    sync
      .resolve(code)
      .then(async (next) => {
        // На сервере уже есть список — забираем его, иначе выгружаем свой.
        const restored = await sync.pull(next)
        if (!restored) await sync.push(next, subscriptions)
        sync.setState(next)
        setSyncMessage({
          text: restored ? 'Подписки загружены с сервера.' : 'Синхронизация включена.',
          tone: 'default',
        })
      })
      .catch((error: unknown) =>
        setSyncMessage({
          text: error instanceof Error ? error.message : 'Не удалось включить синхронизацию.',
          tone: 'error',
        }),
      )
      .finally(() => setSyncBusy(false))
  }

  const handleSyncDisconnect = () => {
    const current = sync.state
    sync.setState(null)
    setSyncMessage({ text: 'Синхронизация выключена на этом устройстве.', tone: 'default' })
    if (current) void deleteVault(current.vaultId)
  }

  const overdueCount = countOverdue(subscriptions, today)
  const wide = useWide()

  // Число просроченных платежей на иконке приложения (iOS 16.4+, установленное приложение).
  useEffect(() => {
    const badge = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>
      clearAppBadge?: () => Promise<void>
    }
    const request = overdueCount > 0 ? badge.setAppBadge?.(overdueCount) : badge.clearAppBadge?.()
    request?.catch(() => undefined)
  }, [overdueCount])

  const refreshPushState = useCallback(() => {
    const state = isNativeApp() ? getNativeNotificationState() : getPushState()
    state.then(setPushState).catch(() => undefined)
  }, [])
  useEffect(() => {
    refreshPushState()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshPushState()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [refreshPushState])
  usePushSync(subscriptions, today, !isNativeApp() && pushState === 'on', reminderSettings)

  // На Android расписание хранится в системе и срабатывает без запущенного приложения.
  // При изменении подписок пересобираем очередь, а при возвращении в приложение обновляем горизонт.
  useEffect(() => {
    if (!isNativeApp() || pushState !== 'on') return
    const syncNative = () =>
      syncNativeNotifications(subscriptions, new Date(), reminderSettings).catch((error: unknown) => {
        if (notificationsOpen) {
          setPushMessage({
            text: error instanceof Error ? error.message : 'Не удалось обновить расписание уведомлений.',
            tone: 'error',
          })
        }
      })
    void syncNative()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void syncNative()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [subscriptions, reminderSettings, pushState, notificationsOpen])

  const editing = editor?.mode === 'edit' ? (subscriptions.find((item) => item.id === editor.id) ?? null) : null
  const formOpen = editor?.mode === 'create' || editing !== null

  const showToast = useCallback((text: string, options: Omit<ToastMessage, 'id' | 'text'> = {}) => {
    setToast({ id: Date.now(), text, ...options })
  }, [])
  const dismissToast = useCallback(() => setToast(null), [])

  const resetFilters = () => {
    setStatusFilter('all')
    setCategoryFilter(null)
    setSearchQuery('')
  }

  const shareFile = (file: ShareFile, downloadedMessage: string) => {
    shareOrDownload(file)
      .then((outcome) => {
        if (outcome === 'downloaded') showToast(downloadedMessage)
      })
      .catch(() => showToast('Не получилось подготовить файл.', { tone: 'error' }))
  }

  const handleSave = (value: SubscriptionValue) => {
    if (editing) {
      dispatch({ type: 'update', subscription: { ...value, id: editing.id }, today })
    } else {
      dispatch({ type: 'add', subscription: { ...value, id: createId() }, today })
    }
    setEditor(null)
  }

  const handleMarkPaid = (subscription: Subscription) => {
    const previousPaidThrough = subscription.paidThrough
    const nextDue = getDueDate(markPaid(subscription))
    captureRows()
    dispatch({ type: 'markPaid', id: subscription.id })
    showToast(`«${subscription.name}» оплачена. Следующий платёж — ${formatDate(nextDue, today)}.`, {
      actionLabel: 'Отменить',
      onAction: () => dispatch({ type: 'setPaidThrough', id: subscription.id, paidThrough: previousPaidThrough }),
    })
  }

  const handleExport = (subscription: Subscription) => {
    shareFile(
      {
        name: icsFileName(subscription.name),
        type: 'text/calendar',
        content: createSubscriptionIcs(subscription, { now: new Date(), today }),
      },
      'Файл .ics сохранён. Откройте его, чтобы добавить платежи в календарь.',
    )
  }

  const handleExportAll = () => {
    const active = subscriptions.filter(isActive)
    if (active.length === 0) {
      showToast('Нет активных подписок для экспорта.')
      return
    }
    shareFile(
      {
        name: 'Подписки.ics',
        type: 'text/calendar',
        content: createAllSubscriptionsIcs(active, { now: new Date(), today }),
      },
      `В файл .ics попали ${formatSubscriptionCount(active.length)}.`,
    )
  }

  const handleBackup = () => {
    shareFile(
      { name: backupFileName(), type: 'application/json', content: createBackup(subscriptions) },
      'Резервная копия сохранена.',
    )
    setLastBackupAt(Date.now())
  }

  const handleRestoreFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return

    let text: string
    try {
      text = await file.text()
    } catch {
      showToast('Не удалось прочитать файл.', { tone: 'error' })
      return
    }

    const result = parseBackup(text)
    if (!result.ok) {
      showToast(result.error, { tone: 'error' })
      return
    }

    const restored = result.subscriptions
    const skippedNote = result.skipped > 0 ? ` Повреждённых записей пропущено: ${result.skipped}.` : ''
    setConfirm({
      title: 'Восстановить из копии?',
      message:
        subscriptions.length > 0
          ? `Текущие ${formatSubscriptionCount(subscriptions.length)} заменятся на ${restored.length} из файла.${skippedNote}`
          : `В копии ${formatSubscriptionCount(restored.length)}.${skippedNote}`,
      confirmLabel: 'Восстановить',
      destructive: subscriptions.length > 0,
      onConfirm: () => {
        dispatch({ type: 'replaceAll', subscriptions: restored })
        resetFilters()
        showToast(`Восстановлено: ${formatSubscriptionCount(restored.length)}.`)
      },
    })
  }

  // Строки плавно переезжают после «Оплачено» и удаления.
  useLayoutEffect(() => { playRows() }, [subscriptions])

  const requestDelete = (subscription: Subscription) => {
    setConfirm({
      title: `Удалить «${subscription.name}»?`,
      message: 'Подписка исчезнет из списка вместе с историей платежей.',
      confirmLabel: 'Удалить',
      destructive: true,
      onConfirm: () => {
        const index = subscriptions.findIndex((item) => item.id === subscription.id)
        const removed = subscriptions[index]
        captureRows()
        dispatch({ type: 'delete', id: subscription.id })
        setEditor(null)
        showToast(`«${subscription.name}» удалена.`, removed && {
          actionLabel: 'Отменить',
          onAction: () => {
            captureRows()
            dispatch({ type: 'restore', subscription: removed, index })
          },
        })
      },
    })
  }

  const requestReset = () => {
    setConfirm({
      title: 'Удалить все данные?',
      message: `С этого устройства удалятся ${formatSubscriptionCount(subscriptions.length)}. Перед этим можно сохранить резервную копию.`,
      confirmLabel: 'Удалить всё',
      destructive: true,
      onConfirm: () => {
        dispatch({ type: 'reset' })
        resetFilters()
        showToast('Все данные удалены.')
      },
    })
  }

  const openNotifications = () => {
    setPushMessage(null)
    setNotificationsOpen(true)
    // Разрешение могли поменять в Настройках, пока приложение было свёрнуто.
    refreshPushState()
  }

  // Запрос разрешения уходит синхронно внутри нажатия: иначе iOS его не покажет.
  const handlePushToggle = (enabled: boolean) => {
    setPushBusy(true)
    setPushMessage(null)
    const request = isNativeApp()
      ? enabled
        ? enableNativeNotifications(subscriptions, new Date(), reminderSettings)
        : disableNativeNotifications()
      : enabled
        ? enablePush(subscriptions, new Date(), reminderSettings)
        : disablePush()
    request
      .then((state) => {
        setPushState(state)
        if (state === 'on') setPushMessage({ text: 'Готово: напоминания придут пушем.', tone: 'default' })
      })
      .catch((error: unknown) => setPushMessage({ text: pushErrorText(error), tone: 'error' }))
      .finally(() => setPushBusy(false))
  }

  const handleTestPush = () => {
    setPushBusy(true)
    setPushMessage(null)
    const request = isNativeApp() ? sendNativeTestNotification() : sendTestPush()
    request
      .then(() => setPushMessage({ text: 'Тестовое уведомление отправлено.', tone: 'default' }))
      .catch((error: unknown) => setPushMessage({ text: pushErrorText(error), tone: 'error' }))
      .finally(() => setPushBusy(false))
  }

  const menuItems: MenuItem[] = [
    {
      id: 'sync',
      label: 'Синхронизация',
      icon: <CloudIcon />,
      disabled: !isSyncAvailable,
      onSelect: () => {
        setSyncMessage(null)
        setSyncOpen(true)
      },
    },
    {
      id: 'appearance',
      label: 'Оформление',
      icon: <AppearanceIcon />,
      onSelect: () => setAppearanceOpen(true),
    },
    {
      id: 'export-all',
      label: 'Все в календарь',
      icon: <CalendarPlusIcon />,
      disabled: subscriptions.length === 0,
      onSelect: handleExportAll,
    },
    {
      id: 'backup',
      label: 'Сохранить копию',
      icon: <ArrowDownDocIcon />,
      disabled: subscriptions.length === 0,
      onSelect: handleBackup,
    },
    {
      id: 'restore',
      label: 'Восстановить из копии',
      icon: <ArrowUpDocIcon />,
      onSelect: () => restoreInputRef.current?.click(),
    },
    {
      id: 'reset',
      label: 'Удалить все данные',
      icon: <TrashIcon />,
      destructive: true,
      disabled: subscriptions.length === 0,
      onSelect: requestReset,
    },
  ]

  const openCreate = () => setEditor({ mode: 'create' })
  const openEdit = (subscription: Subscription) => setEditor({ mode: 'edit', id: subscription.id })

  const bank = uiStyle === 'bank'
  // «Ещё» есть только в новом оформлении и только в узком окне: на ПК всё это в боковой панели.
  const currentTab: AppTab = (!bank || wide) && tab === 'more' ? 'home' : tab
  const showEmpty = subscriptions.length === 0 && !(bank && currentTab === 'more')

  // Смена вкладки: новое содержимое проявляется с лёгким подъёмом.
  const mainRef = useRef<HTMLElement>(null)
  const firstTab = useRef(true)
  useLayoutEffect(() => {
    if (firstTab.current) { firstTab.current = false; return }
    if (reduced() || !mainRef.current?.animate) return
    mainRef.current.animate([{ opacity: 0, top: '8px' }, { opacity: 1, top: '0px' }], { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
  }, [currentTab])
  const moreItems: MenuItem[] = [
    { id: 'notifications', label: 'Уведомления', icon: <BellIcon />, onSelect: openNotifications },
    ...menuItems,
  ]

  // Клавиши на ПК: Ctrl+N — новая подписка, Ctrl+1/2/3 — разделы. Не срабатывают при открытом окне.
  useEffect(() => {
    if (!wide) return
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return
      const key = event.key.toLowerCase()
      if (key === 'n' || key === 'т') {
        event.preventDefault()
        setEditor({ mode: 'create' })
      } else if (subscriptions.length > 0 && (key === '1' || key === '2' || key === '3')) {
        event.preventDefault()
        setTab(key === '1' ? 'home' : key === '2' ? 'calendar' : 'stats')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [wide, subscriptions.length, setTab])

  const subscriptionList =
    visibleSubscriptions.length === 0 ? (
      <EmptyState variant="filtered" onAction={resetFilters} />
    ) : (
      <SubscriptionList
        subscriptions={visibleSubscriptions}
        today={today}
        onEdit={openEdit}
        onMarkPaid={handleMarkPaid}
        onDelete={requestDelete}
        onFilters={() => setFiltersOpen(true)}
        filtersActive={filtersActive}
      />
    )
  const backupReminder = needsBackup && (
    <BackupReminder
      onBackup={handleBackup}
      onSnooze={() => setLastBackupAt(Date.now() - BACKUP_REMINDER_MS + BACKUP_SNOOZE_MS)}
    />
  )

  return (
    <div className={styles.shell} data-wide={wide || undefined}>
      {wide && (
        <Sidebar
          tab={subscriptions.length > 0 ? currentTab : null}
          onTabChange={setTab}
          onAdd={openCreate}
          overdueCount={overdueCount}
          items={moreItems}
        />
      )}
      <div className={styles.content}>
      {wide ? (
        currentTab === 'home' && subscriptions.length > 0 ? (
          <HomeHeader query={searchQuery} onQueryChange={setSearchQuery} badge={overdueCount} onBellClick={openNotifications} />
        ) : (
          <div className={styles.safeTop} aria-hidden="true" />
        )
      ) : !bank ? (
        <NavBar title="Подписки" menuItems={menuItems} onBellClick={openNotifications} />
      ) : currentTab === 'home' && subscriptions.length > 0 ? (
        <HomeHeader
          query={searchQuery}
          onQueryChange={setSearchQuery}
          badge={overdueCount}
          onBellClick={openNotifications}
        />
      ) : (
        <div className={styles.safeTop} aria-hidden="true" />
      )}

      <main ref={mainRef} className={styles.main} data-tab={showEmpty ? 'empty' : currentTab}>
        {showEmpty ? (
          <EmptyState variant="empty" onAction={openCreate} />
        ) : bank && currentTab === 'more' ? (
          <MoreView items={moreItems} />
        ) : currentTab === 'stats' ? (
          <StatsView subscriptions={subscriptions} today={today} rates={rates} uiStyle={uiStyle} />
        ) : currentTab === 'calendar' ? (
          <CalendarView
            subscriptions={subscriptions}
            today={today}
            rates={rates}
            hidden={hideAmounts}
            onOpen={openEdit}
            onMarkPaid={handleMarkPaid}
            onExportAll={bank ? handleExportAll : undefined}
          />
        ) : bank ? (
          <>
            <div className={styles.overview}>
            <SpendHero
              subscriptions={subscriptions}
              today={today}
              rates={rates}
              hidden={hideAmounts}
              onToggleHidden={() => setHideAmounts((value) => !value)}
            />
            <UpcomingStrip
              subscriptions={subscriptions}
              today={today}
              hidden={hideAmounts}
              onOpen={openEdit}
              onShowAll={() => setTab('calendar')}
            />
            </div>
            {backupReminder}
            {subscriptionList}
          </>
        ) : (
          <>
            {backupReminder}
            <div className={styles.overview}>
            <SummaryBar
              subscriptions={subscriptions}
              today={today}
              rates={rates}
              hidden={hideAmounts}
              onToggleHidden={() => setHideAmounts((value) => !value)}
            />
            <NextPayment subscriptions={subscriptions} today={today} hidden={hideAmounts} onOpen={openEdit} />
            </div>
            {subscriptions.length >= 6 && <SearchField value={searchQuery} onChange={setSearchQuery} />}
            {subscriptionList}
          </>
        )}
      </main>

      </div>
      {wide ? null : bank ? (
        <TabBar tab={currentTab} empty={subscriptions.length === 0} onTabChange={setTab} onAdd={openCreate} />
      ) : (
        <BottomBar tab={subscriptions.length > 0 ? currentTab : null} onTabChange={setTab} onAdd={openCreate} />
      )}

      <SubscriptionForm
        open={formOpen}
        subscription={editing}
        categories={categories}
        today={today}
        onCancel={() => setEditor(null)}
        onSave={handleSave}
        onDelete={requestDelete}
        onExport={handleExport}
        onMarkPaid={handleMarkPaid}
        uiStyle={uiStyle}
      />
      <NotificationsSheet
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        pushState={pushState}
        busy={pushBusy}
        message={pushMessage}
        settings={reminderSettings}
        onSettingsChange={setReminderSettings}
        onPushToggle={handlePushToggle}
        onTestPush={handleTestPush}
        onExportAll={handleExportAll}
        exportDisabled={subscriptions.length === 0}
        nativeNotifications={isNativeApp()}
      />
      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        subscriptions={subscriptions}
        rates={rates}
        today={today}
        status={statusFilter}
        onStatusChange={setStatusFilter}
        categories={categories}
        category={activeCategory}
        onCategoryChange={setCategoryFilter}
        onReset={resetFilters}
      />
      <AppearanceSheet
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
        accent={accent}
        onAccentChange={setAccent}
        uiStyle={uiStyle}
        onUiStyleChange={setUiStyle}
      />
      <SyncSheet
        open={syncOpen}
        onClose={() => setSyncOpen(false)}
        state={sync.state}
        busy={syncBusy}
        message={syncMessage}
        onConnect={handleSyncConnect}
        onDisconnect={handleSyncDisconnect}
      />
      <ConfirmSheet request={confirm} onClose={() => setConfirm(null)} />
      <Toast toast={toast} onDismiss={dismissToast} />

      <input
        ref={restoreInputRef}
        type="file"
        accept="application/json,.json"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void handleRestoreFile(event)
        }}
      />
    </div>
  )
}
