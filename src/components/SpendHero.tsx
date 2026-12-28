import { CURRENCY_SYMBOLS } from '../constants'
import type { Subscription } from '../types'
import { parseISODate } from '../utils/dateUtils'
import { formatDate, pluralize } from '../utils/format'
import { getMonthlyTotalRub, type Rates } from '../utils/rates'
import { countOverdue, isActive } from '../utils/subscriptionUtils'
import { Amount } from './Amount'
import { EyeIcon, EyeOffIcon } from './icons'
import styles from './SpendHero.module.css'
import { StatusLamp } from './StatusLamp'

interface SpendHeroProps {
  subscriptions: readonly Subscription[]
  today: Date
  rates: Rates | null
  hidden: boolean
  onToggleHidden: () => void
}

/** Траты в месяц крупно по центру, как баланс в банке. Нажатие на сумму или глаз прячет цифры. */
export function SpendHero({ subscriptions, today, rates, hidden, onToggleHidden }: SpendHeroProps) {
  const active = subscriptions.filter(isActive)
  const total = getMonthlyTotalRub(subscriptions, rates, today)
  const overdueCount = countOverdue(subscriptions, today)
  const foreign = [...new Set(active.filter((item) => item.currency !== 'RUB').map((item) => item.currency))]
    .map((currency) => CURRENCY_SYMBOLS[currency])
    .join(' и ')

  let note: string | null = null
  if (total.missing.length > 0) {
    note = `Без ${total.missing.map((currency) => CURRENCY_SYMBOLS[currency]).join(' и ')}: курс загрузится, когда появится интернет.`
  } else if (total.converted && rates) {
    note = `${foreign} пересчитаны по курсу ЦБ на ${formatDate(parseISODate(rates.date), today)}.`
  }

  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.label}>
        <h2 id="hero-title" className={styles.title}>
          Траты в месяц
        </h2>
        <button
          type="button"
          className={styles.eye}
          aria-label="Скрыть суммы"
          aria-pressed={hidden}
          onClick={onToggleHidden}
        >
          {hidden ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>

      {active.length > 0 ? (
        <>
          <button type="button" className={`tabular ${styles.total}`} onClick={onToggleHidden} aria-pressed={hidden}>
            <Amount amount={total.amount} currency="RUB" hidden={hidden} />
          </button>
          <p className={`tabular ${styles.yearly}`}>
            <Amount amount={total.amount * 12} currency="RUB" hidden={hidden} /> в год
          </p>
        </>
      ) : (
        <p className={styles.empty}>Нет активных подписок</p>
      )}

      <div className={styles.pills}>
        <span className={styles.pill}>
          {active.length} {pluralize(active.length, ['активная', 'активные', 'активных'])}
        </span>
        {overdueCount > 0 && (
          <span className={`${styles.pill} ${styles.overdue}`}>
            <StatusLamp lamp="red" size="small" />
            Просрочено: {overdueCount}
          </span>
        )}
      </div>

      {total.trial > 0 && (
        <p className={styles.note}>
          Ещё <Amount amount={total.trial} currency="RUB" hidden={hidden} /> в месяц, когда закончатся пробные периоды.
        </p>
      )}
      {note && <p className={styles.note}>{note}</p>}
    </section>
  )
}
