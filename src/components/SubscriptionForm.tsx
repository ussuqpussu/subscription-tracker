import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  BILLING_PERIOD_LABELS,
  BILLING_PERIODS,
  CURRENCIES,
  CURRENCY_SYMBOLS,
  MAX_CUSTOM_DAYS,
  SERVICE_PRESETS,
  STATUS_LABELS,
  STATUSES,
  type ServicePreset,
  type UiStyle,
} from '../constants'
import type { BillingPeriod, Currency, Status, Subscription } from '../types'
import { loadCatalog } from '../utils/catalog'
import { getDaysUntil, getDueDate, parseISODate, toISODate } from '../utils/dateUtils'
import { formatDate, formatDueText, formatMoney, formatPaymentCount } from '../utils/format'
import { getDisplayHost, MAX_URL_LENGTH, normalizeUrl } from '../utils/logo'
import { LogoError, readLogoFile } from '../utils/logoImage'
import {
  createEmptyDraft,
  DRAFT_FIELD_ORDER,
  draftFromSubscription,
  MAX_CATEGORY_LENGTH,
  MAX_NAME_LENGTH,
  MAX_NOTES_LENGTH,
  validateDraft,
  type DraftErrors,
  type DraftField,
  type SubscriptionDraft,
} from '../utils/validation'
import { ArrowUpRightIcon, CalendarPlusIcon, CheckIcon, ChevronDownIcon, TrashIcon, XIcon } from './icons'
import { Logo } from './Logo'
import { ReminderPicker } from './ReminderPicker'
import { SearchField } from './SearchField'
import { SegmentedControl, type SegmentOption } from './SegmentedControl'
import { Sheet } from './Sheet'
import styles from './SubscriptionForm.module.css'

export type SubscriptionValue = Omit<Subscription, 'id' | 'paidThrough'>

interface SubscriptionFormProps {
  open: boolean
  /** null — новая подписка. */
  subscription: Subscription | null
  categories: readonly string[]
  today: Date
  onCancel: () => void
  onSave: (value: SubscriptionValue) => void
  onDelete: (subscription: Subscription) => void
  onExport: (subscription: Subscription) => void
  onMarkPaid: (subscription: Subscription) => void
  /** «bank» — сумма крупно наверху, сервисы лентой, настройки одним списком. */
  uiStyle?: UiStyle
}

/** Столько строк истории платежей показываем в форме. */
const MAX_HISTORY_ROWS = 12
/** Столько готовых сервисов показываем разом: каждый грузит свой логотип. */
const MAX_PRESETS = 24

const TITLE_ID = 'subscription-form-title'

export function SubscriptionForm({ open, onCancel, ...props }: SubscriptionFormProps) {
  return (
    <Sheet open={open} onClose={onCancel} labelledBy={TITLE_ID}>
      <FormContent onCancel={onCancel} {...props} />
    </Sheet>
  )
}

const CURRENCY_OPTIONS: readonly SegmentOption<Currency>[] = CURRENCIES.map((currency) => ({
  value: currency,
  label: CURRENCY_SYMBOLS[currency],
  ariaLabel: currency,
}))

const STATUS_OPTIONS: readonly SegmentOption<Status>[] = STATUSES.map((status) => ({
  value: status,
  label: status === 'paused' ? 'Пауза' : STATUS_LABELS[status],
}))

function FormContent({
  subscription,
  categories,
  today,
  onCancel,
  onSave,
  onDelete,
  onExport,
  onMarkPaid,
  uiStyle = 'glass',
}: Omit<SubscriptionFormProps, 'open'>) {
  const bank = uiStyle === 'bank'
  const [draft, setDraft] = useState<SubscriptionDraft>(() =>
    subscription ? draftFromSubscription(subscription) : createEmptyDraft(toISODate(today)),
  )
  const [errors, setErrors] = useState<DraftErrors>({})
  const [logoError, setLogoError] = useState<string | null>(null)
  // Каталог сервисов: сначала встроенный, затем — полный с сервера, если он доступен.
  const [catalog, setCatalog] = useState<readonly ServicePreset[]>(SERVICE_PRESETS)
  const [presetQuery, setPresetQuery] = useState('')
  // Значок сайта грузится не на каждую букву, а когда ввод ссылки затих.
  const [previewUrl, setPreviewUrl] = useState(() => normalizeUrl(draft.url))
  const fieldRefs = useRef<Partial<Record<DraftField, HTMLInputElement | null>>>({})
  const uid = useId()
  const id = (field: string) => `${uid}-${field}`

  const update = <K extends keyof SubscriptionDraft>(key: K, value: SubscriptionDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    if (key in errors) {
      setErrors((current) => {
        const next = { ...current }
        delete next[key as DraftField]
        return next
      })
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setPreviewUrl(normalizeUrl(draft.url)), 600)
    return () => window.clearTimeout(timer)
  }, [draft.url])

  // Каталог нужен только при создании подписки; офлайн остаётся встроенный список.
  useEffect(() => {
    if (subscription) return
    const controller = new AbortController()
    loadCatalog(controller.signal)
      .then(setCatalog)
      .catch(() => undefined)
    return () => controller.abort()
  }, [subscription])

  const presets = useMemo(() => {
    const query = presetQuery.trim().toLocaleLowerCase('ru')
    const found = query === '' ? catalog : catalog.filter((item) => item.name.toLocaleLowerCase('ru').includes(query))
    return found.slice(0, MAX_PRESETS)
  }, [catalog, presetQuery])

  const handleLogoFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    setLogoError(null)
    readLogoFile(file)
      .then((logo) => update('logo', logo))
      .catch((error: unknown) =>
        setLogoError(error instanceof LogoError ? error.message : 'Не получилось загрузить картинку.'),
      )
  }

  const handleSave = () => {
    const result = validateDraft(draft)
    if (!result.ok) {
      setErrors(result.errors)
      const firstInvalid = DRAFT_FIELD_ORDER.find((field) => result.errors[field])
      if (firstInvalid) fieldRefs.current[firstInvalid]?.focus()
      return
    }
    onSave(result.value)
  }

  const errorProps = (field: DraftField) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? id(`${field}-error`) : undefined,
  })

  const renderError = (field: DraftField) =>
    errors[field] ? (
      <p id={id(`${field}-error`)} className={styles.error}>
        {errors[field]}
      </p>
    ) : null

  const isEdit = subscription !== null
  const active = subscription?.status === 'active'
  const dueDate = subscription ? getDueDate(subscription) : null

  // История: последние оплаты и прошлые цены, от новых к старым.
  const payments = [...(subscription?.payments ?? [])].reverse().slice(0, MAX_HISTORY_ROWS)
  const priceChanges = [...(subscription?.priceHistory ?? [])].reverse()
  const history = [
    ...priceChanges.map((change) => ({
      id: `price:${change.date}:${change.price}`,
      label: `Цена до ${formatDate(parseISODate(change.date), today)}`,
      value: formatMoney(change.price, change.currency),
    })),
    ...payments.map((payment) => ({
      id: `paid:${payment.date}:${payment.amount}`,
      label: `Оплачено ${formatDate(parseISODate(payment.date), today)}`,
      value: formatMoney(payment.amount, payment.currency),
    })),
  ]
  const paidTotal = (subscription?.payments ?? []).reduce((sum, payment) => sum + payment.amount, 0)
  const historyHint = subscription?.payments?.length
    ? `Всего отмечено: ${formatMoney(paidTotal, subscription.currency)} за ${formatPaymentCount(subscription.payments.length)}.`
    : 'Цена менялась. Отмечайте оплату, чтобы видеть историю платежей.'

  const priceInput = (
    <input
      id={id('price')}
      ref={(element) => {
        fieldRefs.current.price = element
      }}
      className={`tabular ${bank ? styles.heroInput : styles.inlineInput}`}
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      placeholder="0"
      value={draft.price}
      onChange={(event) => update('price', event.target.value)}
      // Крупное поле суммы растёт вместе с числом, чтобы знак валюты стоял вплотную.
      style={bank ? { width: `${Math.max(draft.price.length, 1) + 0.4}ch` } : undefined}
      {...errorProps('price')}
    />
  )

  // Новое оформление: сумма крупно по центру и валюты капсулами, как ввод суммы перевода в банке.
  const amountHero = (
    <div className={styles.amountHero}>
      <label htmlFor={id('price')} className="visually-hidden">
        Сумма
      </label>
      <div className={styles.heroAmount}>
        {priceInput}
        <span className={styles.heroSymbol} aria-hidden="true">
          {CURRENCY_SYMBOLS[draft.currency]}
        </span>
      </div>
      {renderError('price')}
      <div className={styles.heroCurrencies} role="radiogroup" aria-label="Валюта">
        {CURRENCIES.map((currency) => (
          <button
            key={currency}
            type="button"
            role="radio"
            aria-checked={draft.currency === currency}
            aria-label={currency}
            className={`chip ${styles.heroCurrency}`}
            onClick={() => update('currency', currency)}
          >
            {CURRENCY_SYMBOLS[currency]}
          </button>
        ))}
      </div>
    </div>
  )

  const siteRows = (
    <>
          <Row label="Сайт" htmlFor={id('url')}>
            <input
              id={id('url')}
              ref={(element) => {
                fieldRefs.current.url = element
              }}
              type="url"
              inputMode="url"
              className={styles.inlineInput}
              placeholder="kinopoisk.ru"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              maxLength={MAX_URL_LENGTH}
              value={draft.url}
              onChange={(event) => update('url', event.target.value)}
              {...errorProps('url')}
            />
          </Row>
          {renderError('url')}

          <div className={styles.logoActions}>
            <label className={`chip ${styles.logoButton}`}>
              <input type="file" accept="image/*" className="visually-hidden" onChange={handleLogoFile} />
              {draft.logo ? 'Заменить логотип' : 'Свой логотип'}
            </label>
            {draft.logo && (
              <button type="button" className="chip" onClick={() => update('logo', null)}>
                Убрать
              </button>
            )}
          </div>
          {logoError && <p className={styles.error}>{logoError}</p>}
    </>
  )

  return (
    <div className={styles.form}>
      <header className={styles.header} data-sheet-drag>
        <button type="button" className={styles.headerButton} onClick={onCancel}>
          Отмена
        </button>
        <h2 id={TITLE_ID} className={styles.title}>
          {isEdit ? 'Подписка' : 'Новая подписка'}
        </h2>
        <button type="button" className={`${styles.headerButton} ${styles.done}`} onClick={handleSave}>
          Готово
        </button>
      </header>

      <div className={styles.body}>
        <Group>
          <div className={styles.field}>
            <Logo
              subscription={{ name: draft.name, url: previewUrl ?? undefined, logo: draft.logo ?? undefined }}
              className={styles.fieldLogo}
            />
            <label htmlFor={id('name')} className="visually-hidden">
              Название
            </label>
            <input
              id={id('name')}
              ref={(element) => {
                fieldRefs.current.name = element
              }}
              className={styles.nameInput}
              placeholder="Название, например Кинопоиск"
              autoComplete="off"
              enterKeyHint="next"
              maxLength={MAX_NAME_LENGTH}
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
              {...errorProps('name')}
            />
          </div>
          {renderError('name')}

          {bank ? amountHero : siteRows}
        </Group>
        {!bank && (
          <p className={styles.hint}>Логотип подставится с сайта автоматически. Можно загрузить свою картинку.</p>
        )}

        {!isEdit && (
          <section className={styles.section} aria-labelledby={id('presets')}>
            <h3 id={id('presets')} className={styles.groupTitle}>
              Популярные сервисы
            </h3>
            <SearchField
              value={presetQuery}
              onChange={setPresetQuery}
              label="Поиск по готовым сервисам"
              placeholder="Найти сервис"
            />
            {presets.length === 0 ? (
              <p className={styles.hint}>Ничего не нашлось. Введите название вручную — логотип подставится с сайта.</p>
            ) : (
              <div className={styles.presets}>
                {presets.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className={styles.preset}
                    onClick={() => {
                      setDraft((current) => ({
                        ...current,
                        name: preset.name,
                        url: preset.url,
                        category: preset.category,
                        logo: null,
                      }))
                      setPreviewUrl(preset.url)
                      setErrors({})
                    }}
                  >
                    <Logo subscription={{ name: preset.name, url: preset.url }} className={styles.presetLogo} />
                    <span className={styles.presetName}>{preset.name}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <Group title="Оплата">
          {!bank && (
            <>
          <Row label="Сумма" htmlFor={id('price')}>
            {priceInput}
          </Row>
          {renderError('price')}

          <Row label="Валюта" labelId={id('currency')}>
            <SegmentedControl
              ariaLabelledBy={id('currency')}
              size="compact"
              className={styles.currency}
              options={CURRENCY_OPTIONS}
              value={draft.currency}
              onChange={(value) => update('currency', value)}
            />
          </Row>
            </>
          )}

          <Row label="Дата платежа" htmlFor={id('startDate')}>
            <input
              id={id('startDate')}
              ref={(element) => {
                fieldRefs.current.startDate = element
              }}
              type="date"
              min="1970-01-01"
              max="2100-12-31"
              className={`tabular ${styles.inlineInput} ${styles.dateInput}`}
              value={draft.startDate}
              // Кнопка «Сбросить» в системном календаре присылает пустую строку: дата платежа обязательна.
              onChange={(event) => update('startDate', event.target.value || toISODate(today))}
              {...errorProps('startDate')}
            />
          </Row>
          {renderError('startDate')}

          <Row label="Пробный до" htmlFor={id('trialUntil')}>
            <span className={styles.dateRow}>
              <input
                id={id('trialUntil')}
                ref={(element) => {
                  fieldRefs.current.trialUntil = element
                }}
                type="date"
                min="1970-01-01"
                max="2100-12-31"
                className={`tabular ${styles.inlineInput} ${styles.dateInput}`}
                value={draft.trialUntil}
                onChange={(event) => update('trialUntil', event.target.value)}
                {...errorProps('trialUntil')}
              />
              {draft.trialUntil && (
                <button
                  type="button"
                  className={styles.clearDate}
                  aria-label="Убрать пробный период"
                  onClick={() => update('trialUntil', '')}
                >
                  <XIcon />
                </button>
              )}
            </span>
          </Row>
          {renderError('trialUntil')}

          <Row label="Повтор" htmlFor={id('billingPeriod')}>
            <span className={styles.selectWrap}>
              <select
                id={id('billingPeriod')}
                className={styles.select}
                value={draft.billingPeriod}
                onChange={(event) => update('billingPeriod', event.target.value as BillingPeriod)}
              >
                {BILLING_PERIODS.map((period) => (
                  <option key={period} value={period}>
                    {BILLING_PERIOD_LABELS[period]}
                  </option>
                ))}
              </select>
              <ChevronDownIcon />
            </span>
          </Row>

          {draft.billingPeriod === 'custom' && (
            <>
              <Row label="Каждые, дней" htmlFor={id('customDays')}>
                <input
                  id={id('customDays')}
                  ref={(element) => {
                    fieldRefs.current.customDays = element
                  }}
                  className={`tabular ${styles.inlineInput}`}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="30"
                  value={draft.customDays}
                  onChange={(event) =>
                    update('customDays', event.target.value.replace(/\D/g, '').slice(0, String(MAX_CUSTOM_DAYS).length))
                  }
                  {...errorProps('customDays')}
                />
              </Row>
              {renderError('customDays')}
            </>
          )}
        </Group>
        <p className={styles.hint}>
          Дата первого или последнего списания. Следующие платежи посчитаются сами. «Пробный до» — дата окончания
          бесплатного периода: напомним накануне, чтобы успеть отменить.
        </p>

        <Group title="Детали">
          <Row label="Категория" htmlFor={id('category')}>
            <input
              id={id('category')}
              className={styles.inlineInput}
              placeholder="Без категории"
              autoComplete="off"
              maxLength={MAX_CATEGORY_LENGTH}
              value={draft.category}
              onChange={(event) => update('category', event.target.value)}
            />
          </Row>
          {categories.length > 0 && (
            <div className={styles.suggestions} role="group" aria-label="Выбрать категорию">
              {categories.map((category) => (
                <button
                  key={category}
                  type="button"
                  className="chip"
                  aria-pressed={draft.category.trim().toLocaleLowerCase('ru') === category.toLocaleLowerCase('ru')}
                  onClick={() => update('category', category)}
                >
                  {category}
                </button>
              ))}
            </div>
          )}
          <Row label="Статус" labelId={id('status')}>
            <SegmentedControl
              ariaLabelledBy={id('status')}
              size="compact"
              className={styles.status}
              options={STATUS_OPTIONS}
              value={draft.status}
              onChange={(value) => update('status', value)}
            />
          </Row>
          {bank && siteRows}
        </Group>

        <Group title="Напоминания" titleId={id('reminders')}>
          <ReminderPicker
            labelledBy={id('reminders')}
            value={draft.reminders}
            onChange={(value) => update('reminders', value)}
          />
        </Group>
        <p className={styles.hint}>Придут уведомлением, если оно включено в «Уведомлениях». Попадут и в файл .ics для календаря.</p>

        <Group title="Заметки" titleId={id('notes-title')}>
          <textarea
            className={styles.notes}
            aria-labelledby={id('notes-title')}
            rows={3}
            maxLength={MAX_NOTES_LENGTH}
            placeholder="Например: семейный тариф, оплата с карты …1234"
            value={draft.notes}
            onChange={(event) => update('notes', event.target.value)}
          />
        </Group>

        {history.length > 0 && (
          <>
            <Group title="История">
              {history.map((entry) => (
                <div key={entry.id} className={styles.row}>
                  <span className={styles.rowLabel}>{entry.label}</span>
                  <span className={`tabular ${styles.historyValue}`}>{entry.value}</span>
                </div>
              ))}
            </Group>
            <p className={styles.hint}>{historyHint}</p>
          </>
        )}

        {subscription && (
          <Group>
            {active && dueDate && (
              <button type="button" className={styles.action} onClick={() => onMarkPaid(subscription)}>
                <span className={styles.actionText}>
                  Отметить оплату
                  <span className={styles.actionHint}>
                    Срок: {formatDate(dueDate, today)}, {formatDueText(getDaysUntil(dueDate, today))}
                  </span>
                </span>
                <CheckIcon />
              </button>
            )}
            {subscription.url && (
              <a className={styles.action} href={subscription.url} target="_blank" rel="noopener noreferrer">
                <span className={styles.actionText}>
                  Открыть сайт
                  <span className={styles.actionHint}>{getDisplayHost(subscription.url)}</span>
                </span>
                <ArrowUpRightIcon />
              </a>
            )}
            <button type="button" className={styles.action} onClick={() => onExport(subscription)}>
              <span className={styles.actionText}>Добавить в календарь</span>
              <CalendarPlusIcon />
            </button>
            <button
              type="button"
              className={`${styles.action} ${styles.destructive}`}
              onClick={() => onDelete(subscription)}
            >
              <span className={styles.actionText}>Удалить подписку</span>
              <TrashIcon />
            </button>
          </Group>
        )}
      </div>
    </div>
  )
}

function Group({ title, titleId, children }: { title?: string; titleId?: string; children: ReactNode }) {
  return (
    <section className={styles.section} data-group={title}>
      {title && (
        <h3 id={titleId} className={styles.groupTitle}>
          {title}
        </h3>
      )}
      <div className={styles.group}>{children}</div>
    </section>
  )
}

type RowProps = { label: string; children: ReactNode } & (
  | { htmlFor: string; labelId?: never }
  | { labelId: string; htmlFor?: never }
)

function Row({ label, htmlFor, labelId, children }: RowProps) {
  return (
    <div className={styles.row}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={styles.rowLabel}>
          {label}
        </label>
      ) : (
        <span id={labelId} className={styles.rowLabel}>
          {label}
        </span>
      )}
      <div className={styles.rowControl}>{children}</div>
    </div>
  )
}
